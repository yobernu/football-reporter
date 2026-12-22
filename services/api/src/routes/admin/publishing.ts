import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import {
  type ReportPublishEnqueuer,
  getPublicationState,
  listEditorialPolicies,
  requestCorrection,
  requestManualPublish,
  retractArticle,
  setGlobalKillSwitch,
  updateEditorialPolicy,
} from "../../modules/publishing.module";
import {
  correctReportSchema,
  killSwitchSchema,
  retractReportSchema,
  updatePolicySchema,
} from "../../schemas/admin.schemas";

export function createAdminPublishingRoutes(
  db: Database,
  auth: AuthInstance,
  enqueuer: ReportPublishEnqueuer,
) {
  return new Elysia()
    .get("/admin/policies", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      return listEditorialPolicies(db);
    })
    .patch("/admin/policies/:id", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      return updateEditorialPolicy(db, admin.id, params.id, updatePolicySchema.parse(body));
    })
    .post("/admin/policies/kill-switch", async ({ request, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const { engaged, reason } = killSwitchSchema.parse(body);
      return setGlobalKillSwitch(db, admin.id, engaged, reason);
    })
    .get("/admin/reports/:id/publication", async ({ request, params }) => {
      await requireAdminSession(auth, request.headers);
      return getPublicationState(db, params.id);
    })
    .post("/admin/reports/:id/publish", async ({ request, params }) => {
      const admin = await requireAdminSession(auth, request.headers);
      return requestManualPublish(db, enqueuer, admin.id, params.id);
    })
    .post("/admin/reports/:id/correct", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      return requestCorrection(db, enqueuer, admin.id, params.id, correctReportSchema.parse(body));
    })
    .post("/admin/reports/:id/retract", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const { reason } = retractReportSchema.parse(body);
      return retractArticle(db, admin.id, params.id, reason);
    });
}
