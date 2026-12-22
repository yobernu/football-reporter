import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import {
  approveReport,
  getReportDetail,
  listReports,
  rejectReport,
  updateReportContent,
  validateReportForReview,
} from "../../modules/reports.module";
import {
  rejectReportSchema,
  reportsQuerySchema,
  updateReportSchema,
} from "../../schemas/admin.schemas";

export function createAdminReportRoutes(db: Database, auth: AuthInstance) {
  return new Elysia({ prefix: "/admin/reports" })
    .get("/", async ({ request, query }) => {
      await requireAdminSession(auth, request.headers);
      return listReports(db, reportsQuerySchema.parse(query));
    })
    .get("/:id", async ({ request, params }) => {
      await requireAdminSession(auth, request.headers);
      return getReportDetail(db, params.id);
    })
    .get("/:id/validation", async ({ request, params }) => {
      await requireAdminSession(auth, request.headers);
      return { validation: await validateReportForReview(db, params.id) };
    })
    .patch("/:id", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const patch = updateReportSchema.parse(body);
      return updateReportContent(db, admin.id, params.id, patch);
    })
    .post("/:id/approve", async ({ request, params }) => {
      const admin = await requireAdminSession(auth, request.headers);
      return approveReport(db, admin.id, params.id);
    })
    .post("/:id/reject", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const { reason } = rejectReportSchema.parse(body);
      return rejectReport(db, admin.id, params.id, reason);
    });
}
