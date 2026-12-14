import { APP_NAME, EDITORIAL_CATEGORIES, utcNowIso } from "@football-reporter/core";
import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import { listTeamsWithAliases } from "../../modules/teams.module";

export function createPublicRoutes(db: Database) {
  return new Elysia()
    .get("/health", () => ({
      status: "ok" as const,
      service: "api" as const,
      app: APP_NAME,
      timestamp: utcNowIso(),
    }))
    .get("/teams", async () => {
      const teams = await listTeamsWithAliases(db, true);
      return {
        teams: teams.map(({ id, name, slug, shortName, country, logoUrl }) => ({
          id,
          name,
          slug,
          shortName,
          country,
          logoUrl,
        })),
      };
    })
    .get("/categories", () => ({
      categories: EDITORIAL_CATEGORIES,
    }));
}
