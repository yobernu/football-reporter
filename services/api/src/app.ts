import { APP_NAME } from "@football-reporter/core";
import { createDb, type Database } from "@football-reporter/database";
import {
  QUEUE_NAMES,
  type ReportCorrectPayload,
  type ReportPublishPayload,
  type SourceCollectPayload,
  createQueue,
  jobKey,
} from "@football-reporter/queue";
import { Elysia } from "elysia";
import { createAuth } from "./auth";
import { applyCorsHeadersToResponse, buildCorsHeaders } from "./middleware/cors";
import { formatApiError } from "./middleware/error-handler";
import { createRateLimiter } from "./middleware/rate-limit";
import type { ReportPublishEnqueuer } from "./modules/publishing.module";
import type { SourceCollectEnqueuer } from "./modules/sources.module";
import { createAdminAuthRoutes } from "./routes/admin/auth";
import { createAdminNewsRoutes } from "./routes/admin/news-items";
import { createAdminOperationsRoutes } from "./routes/admin/operations";
import { createAdminPublishingRoutes } from "./routes/admin/publishing";
import { createAdminReportRoutes } from "./routes/admin/reports";
import { createAdminSourceRoutes } from "./routes/admin/sources";
import { createAdminStoryRoutes } from "./routes/admin/stories";
import { createAdminTeamRoutes } from "./routes/admin/teams";
import { createPublicRoutes } from "./routes/public/index";

export interface ApiAppDependencies {
  db?: Database;
  sourceCollectEnqueuer?: SourceCollectEnqueuer;
  reportPublishEnqueuer?: ReportPublishEnqueuer;
  allowLocalhostSources?: boolean;
}

function createBullMqEnqueuer(): SourceCollectEnqueuer {
  const queue = createQueue<SourceCollectPayload>(QUEUE_NAMES.SOURCE_COLLECT);
  return {
    async enqueue(payload) {
      await queue.add("collect", payload, {
        jobId: payload.processingJobId ?? jobKey("collect", payload.sourceId, Date.now()),
      });
    },
  };
}

function createBullMqReportEnqueuer(): ReportPublishEnqueuer {
  const publishQueue = createQueue<ReportPublishPayload>(QUEUE_NAMES.REPORT_PUBLISH);
  const correctQueue = createQueue<ReportCorrectPayload>(QUEUE_NAMES.REPORT_CORRECT);
  return {
    async enqueuePublish(payload) {
      await publishQueue.add("publish", payload, {
        jobId: jobKey("report-publish", payload.reportId, Date.now()),
      });
    },
    async enqueueCorrection(payload) {
      await correctQueue.add("correct", payload, {
        jobId: jobKey("report-correct", payload.reportId, Date.now()),
      });
    },
  };
}

/** Creates the configured Elysia API application with optional DI for integration tests. */
export function createApiApp(deps: ApiAppDependencies = {}) {
  const db = deps.db ?? createDb().db;
  const auth = createAuth(db);
  const enqueuer = deps.sourceCollectEnqueuer ?? createBullMqEnqueuer();
  const reportEnqueuer = deps.reportPublishEnqueuer ?? createBullMqReportEnqueuer();
  const loginLimiter = createRateLimiter({ maxRequests: 15, windowMs: 60_000 });

  return new Elysia()
    .derive(({ request }) => ({
      requestId: request.headers.get("x-request-id") ?? crypto.randomUUID(),
    }))
    .onBeforeHandle(({ request, set, requestId }) => {
      const cors = buildCorsHeaders(request.headers.get("origin"));
      for (const [key, value] of Object.entries(cors)) {
        set.headers[key] = value;
      }
      set.headers["x-request-id"] = requestId;
    })
    .mapResponse(({ response, request }) => {
      if (response instanceof Response) {
        return applyCorsHeadersToResponse(response, request.headers.get("origin"));
      }
      return response as Response | undefined;
    })
    .onError(({ error, code, set, request, requestId }) => {
      const cors = buildCorsHeaders(request.headers.get("origin"));
      for (const [key, value] of Object.entries(cors)) {
        set.headers[key] = value;
      }
      const resolvedRequestId =
        requestId ?? request.headers.get("x-request-id") ?? crypto.randomUUID();
      set.headers["x-request-id"] = resolvedRequestId;
      const formatted = formatApiError(error, resolvedRequestId, String(code));
      set.status = formatted.status;
      return formatted.body;
    })
    .options("/*", ({ request }) => {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(request.headers.get("origin")),
      });
    })
    .get("/", () => ({
      name: APP_NAME,
      service: "api",
      status: "ok",
      endpoints: {
        health: "/api/v1/health",
        teams: "/api/v1/teams",
        categories: "/api/v1/categories",
      },
    }))
    .all("/api/auth/*", ({ request }) => auth.handler(request))
    .group("/api/v1", (group) =>
      group
        // Default every `/api/v1` response to uncacheable, then let the public routes opt
        // themselves back in. Written as "only if nothing set it" so the two hooks compose
        // whichever order Elysia runs them in: an admin payload — drafts, evidence notes,
        // queue state — must never sit in a shared cache.
        .onAfterHandle(({ set }) => {
          set.headers["cache-control"] ??= "no-store";
        })
        .use(createPublicRoutes(db))
        .use(createAdminAuthRoutes(auth, loginLimiter))
        .use(createAdminTeamRoutes(db, auth))
        .use(
          createAdminSourceRoutes(db, auth, enqueuer, {
            allowLocalhostSources: deps.allowLocalhostSources,
          }),
        )
        .use(createAdminNewsRoutes(db, auth))
        .use(createAdminOperationsRoutes(db, auth, enqueuer))
        .use(createAdminStoryRoutes(db, auth))
        .use(createAdminReportRoutes(db, auth))
        .use(createAdminPublishingRoutes(db, auth, reportEnqueuer)),
    );
}

export const app = createApiApp();
export type ApiApp = typeof app;
