import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import type { AuthInstance } from "../../auth";
import { requireAdminSession } from "../../middleware/require-admin";
import {
  addTeamAlias,
  createTeam,
  listTeamsWithAliases,
  removeTeamAlias,
  updateTeam,
} from "../../modules/teams.module";
import {
  addTeamAliasSchema,
  createTeamSchema,
  updateTeamSchema,
} from "../../schemas/admin.schemas";

export function createAdminTeamRoutes(db: Database, auth: AuthInstance) {
  return new Elysia({ prefix: "/admin/teams" })
    .get("/", async ({ request }) => {
      await requireAdminSession(auth, request.headers);
      return { teams: await listTeamsWithAliases(db, false) };
    })
    .post("/", async ({ request, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const input = createTeamSchema.parse(body);
      const team = await createTeam(db, admin.id, input);
      return { team };
    })
    .patch("/:id", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const patch = updateTeamSchema.parse(body);
      const team = await updateTeam(db, admin.id, params.id, patch);
      return { team };
    })
    .post("/:id/aliases", async ({ request, params, body }) => {
      const admin = await requireAdminSession(auth, request.headers);
      const { alias } = addTeamAliasSchema.parse(body);
      const created = await addTeamAlias(db, admin.id, params.id, alias);
      return { alias: created };
    })
    .delete("/:id/aliases/:aliasId", async ({ request, params }) => {
      const admin = await requireAdminSession(auth, request.headers);
      await removeTeamAlias(db, admin.id, params.id, params.aliasId);
      return { deleted: true };
    });
}
