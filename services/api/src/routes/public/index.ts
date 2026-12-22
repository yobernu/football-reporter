import { APP_NAME, EDITORIAL_CATEGORIES, utcNowIso } from "@football-reporter/core";
import type { Database } from "@football-reporter/database";
import { Elysia } from "elysia";
import {
  getHomePageArticles,
  getPublishedArticleBySlug,
  listArticleSitemapEntries,
  listCategoriesWithCounts,
  listPublishedArticles,
  listRelatedArticles,
  searchPublishedArticles,
} from "../../modules/articles.module";
import { listTeamsWithAliases } from "../../modules/teams.module";
import { articleSearchQuerySchema, articlesQuerySchema } from "../../schemas/public.schemas";

/**
 * Public, unauthenticated API.
 * Every article query runs through the published-only predicate in the articles module;
 * drafts, reports in review, rejected and retracted articles are never reachable here.
 */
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
    .get("/categories", async () => listCategoriesWithCounts(db))
    .get("/home", async () => getHomePageArticles(db))
    .get("/articles", async ({ query }) => {
      const parsed = articlesQuerySchema.parse(query);
      return listPublishedArticles(db, {
        category: parsed.category,
        teamSlug: parsed.team,
        publishedAfter: parsed.from ? new Date(parsed.from) : undefined,
        publishedBefore: parsed.to ? new Date(parsed.to) : undefined,
        page: parsed.page,
        pageSize: parsed.pageSize,
      });
    })
    .get("/articles/:slug", async ({ params }) => getPublishedArticleBySlug(db, params.slug))
    .get("/articles/:slug/related", async ({ params }) => listRelatedArticles(db, params.slug))
    .get("/transfers", async ({ query }) => {
      const parsed = articlesQuerySchema.parse(query);
      return listPublishedArticles(db, {
        category: "transfers",
        teamSlug: parsed.team,
        page: parsed.page,
        pageSize: parsed.pageSize,
      });
    })
    .get("/teams/:slug/articles", async ({ params, query }) => {
      const parsed = articlesQuerySchema.parse(query);
      return listPublishedArticles(db, {
        teamSlug: params.slug,
        category: parsed.category,
        page: parsed.page,
        pageSize: parsed.pageSize,
      });
    })
    .get("/categories/:slug/articles", async ({ params, query }) => {
      const parsed = articlesQuerySchema.parse(query);
      return listPublishedArticles(db, {
        category: params.slug,
        teamSlug: parsed.team,
        page: parsed.page,
        pageSize: parsed.pageSize,
      });
    })
    .get("/search", async ({ query }) => {
      const parsed = articleSearchQuerySchema.parse(query);
      return searchPublishedArticles(db, parsed.q, {
        category: parsed.category,
        teamSlug: parsed.team,
        page: parsed.page,
        pageSize: parsed.pageSize,
      });
    })
    .get("/sitemap", async () => {
      const [articles, teams] = await Promise.all([
        listArticleSitemapEntries(db),
        listTeamsWithAliases(db, true),
      ]);
      return {
        articles,
        teams: teams.map((team) => ({ slug: team.slug })),
        categories: EDITORIAL_CATEGORIES.map((category) => ({ slug: category.slug })),
      };
    });
}
