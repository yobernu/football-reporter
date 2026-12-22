import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import { listNewsItems } from "../../modules/news-items.module";
import { newsItemsQuerySchema } from "../../schemas/admin.schemas";

export function createAdminNewsRoutes(db: Database, auth: AuthInstance) {
  return new Elysia().get("/admin/news-items", async ({ request, query }) => {
    await requireAdminSession(auth, request.headers);
    const parsed = newsItemsQuerySchema.parse(query);
    return listNewsItems(db, {
      sourceId: parsed.sourceId,
      processingStatus: parsed.processingStatus,
      isDuplicate: parsed.isDuplicate === undefined ? undefined : parsed.isDuplicate === "true",
      page: parsed.page,
      pageSize: parsed.pageSize,
    });
  });
}
