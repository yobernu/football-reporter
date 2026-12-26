import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import {
  getAiUsageBreakdown,
  getOperationsSummary,
  listProcessingJobs,
  listSourceHealth,
  retryProcessingJob,
} from "../../modules/operations.module";
import type { SourceCollectEnqueuer } from "../../modules/sources.module";
import { processingJobsQuerySchema } from "../../schemas/admin.schemas";

export function createAdminOperationsRoutes(
  db: Database,
  auth: AuthInstance,
  enqueuer: SourceCollectEnqueuer,
) {
  return new Elysia()
    .get("/admin/operations", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      return getOperationsSummary(db);
    })
    .get("/admin/jobs", async ({ request, query }) => {
      await requireAdminSession(auth, request.headers);
      const parsed = processingJobsQuerySchema.parse(query);
      return listProcessingJobs(db, parsed);
    })
    .post("/admin/jobs/:id/retry", async ({ request, params }) => {
      const admin = await requireAdminSession(auth, request.headers);
      return retryProcessingJob(db, enqueuer, admin.id, params.id);
    })
    .get("/admin/source-health", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      return listSourceHealth(db);
    })
    .get("/admin/ai-usage", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      return getAiUsageBreakdown(db);
    });
}
