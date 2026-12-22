import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import {
  getStoryDetail,
  listStories,
  mergeStories,
  splitStory,
} from "../../modules/stories.module";
import {
  mergeStorySchema,
  splitStorySchema,
  storiesQuerySchema,
} from "../../schemas/admin.schemas";

export function createAdminStoryRoutes(db: Database, auth: AuthInstance) {
  return new Elysia({ prefix: "/admin/stories" })
    .get("/", async ({ request, query }) => {
      await requireAdminSession(auth, request.headers);
      const parsed = storiesQuerySchema.parse(query);
      return listStories(db, parsed);
    })
    .get("/:id", async ({ request, params }) => {
      await requireAdminSession(auth, request.headers);
      return getStoryDetail(db, params.id);
    })
    .post("/:id/merge", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const { targetStoryId } = mergeStorySchema.parse(body);
      const target = await mergeStories(db, admin.id, params.id, targetStoryId);
      return { merged: true, target };
    })
    .post("/:id/split", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const { newsItemIds, title } = splitStorySchema.parse(body);
      return splitStory(db, admin.id, params.id, newsItemIds, title);
    });
}
