import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import {
  type SourceCollectEnqueuer,
  createSource,
  deleteSource,
  getSourceById,
  listSources,
  triggerSourceCollection,
  updateSource,
} from "../../modules/sources.module";
import { createSourceSchema, updateSourceSchema } from "../../schemas/admin.schemas";

export function createAdminSourceRoutes(
  db: Database,
  auth: AuthInstance,
  enqueuer: SourceCollectEnqueuer,
  options: { allowLocalhostSources?: boolean } = {},
) {
  return new Elysia({ prefix: "/admin/sources" })
    .get("/", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      return { sources: await listSources(db) };
    })
    .get("/:id", async ({ request, params }) => {
      await requireAdminSession(auth, request.headers);
      return getSourceById(db, params.id);
    })
    .post("/", async ({ request, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const input = createSourceSchema.parse(body);
      const source = await createSource(db, admin.id, input, {
        allowLocalhost: options.allowLocalhostSources,
      });
      return { source };
    })
    .patch("/:id", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const patch = updateSourceSchema.parse(body);
      const source = await updateSource(db, admin.id, params.id, patch, {
        allowLocalhost: options.allowLocalhostSources,
      });
      return { source };
    })
    .delete("/:id", async ({ request, params }) => {
      const admin = await requireAdminSession(auth, request.headers);
      await deleteSource(db, admin.id, params.id);
      return { deleted: true };
    })
    .post("/:id/collect", async ({ request, params }) => {
      const admin = await requireAdminSession(auth, request.headers);
      return triggerSourceCollection(db, enqueuer, admin.id, params.id);
    });
}
