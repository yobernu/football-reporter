import { desc, processingJobs, sql, type Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import { listNewsItems } from "../../modules/news-items.module";
import { newsItemsQuerySchema } from "../../schemas/admin.schemas";

export function createAdminNewsRoutes(db: Database, auth: AuthInstance) {
  return new Elysia()
    .get("/admin/news-items", async ({ request, query }) => {
      await requireAdminSession(auth, request.headers);
      const parsed = newsItemsQuerySchema.parse(query);
      return listNewsItems(db, {
        sourceId: parsed.sourceId,
        processingStatus: parsed.processingStatus,
        isDuplicate: parsed.isDuplicate === undefined ? undefined : parsed.isDuplicate === "true",
        page: parsed.page,
        pageSize: parsed.pageSize,
      });
    })
    .get("/admin/jobs", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      const jobs = await db
        .select()
        .from(processingJobs)
        .orderBy(desc(processingJobs.createdAt))
        .limit(50);
      return { jobs };
    })
    .get("/admin/operations", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      const [counts] = await db.execute<{
        sources_count: number;
        news_items_count: number;
        failed_jobs_count: number;
      }>(sql`
        SELECT
          (SELECT count(*)::int FROM sources) AS sources_count,
          (SELECT count(*)::int FROM news_items) AS news_items_count,
          (SELECT count(*)::int FROM processing_jobs WHERE status = 'FAILED') AS failed_jobs_count
      `);
      return {
        summary: {
          sourcesCount: counts?.sources_count ?? 0,
          newsItemsCount: counts?.news_items_count ?? 0,
          failedJobsCount: counts?.failed_jobs_count ?? 0,
        },
      };
    });
}
