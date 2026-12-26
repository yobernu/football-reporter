import { APP_NAME, EDITORIAL_CATEGORIES, utcNowIso } from "@football-reporter/core";
import { sql, type Database } from "@football-reporter/database";
import { checkRedisReachable } from "@football-reporter/queue";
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
import {
  getTeamFixtureSummary,
  listRecentResults,
  listUpcomingFixtures,
} from "../../modules/fixtures.module";
import { listTeamsWithAliases } from "../../modules/teams.module";
import { articleSearchQuerySchema, articlesQuerySchema } from "../../schemas/public.schemas";

/**
 * How long a shared cache (a CDN, the web app's fetch cache) may serve each public response,
 * and how long it may keep serving the old one while it refetches. Mirrors the windows the web
 * app sets on its own reads, so a CDN in front of the API does not undo them.
 *
 * `/health` and `/search` are absent on purpose: a cached health check is worthless to a load
 * balancer, and the search query space is unbounded.
 */
const PUBLIC_CACHE_SECONDS: ReadonlyArray<{ prefix: string; maxAge: number; stale: number }> = [
  { prefix: "/home", maxAge: 60, stale: 300 },
  { prefix: "/articles", maxAge: 120, stale: 600 },
  { prefix: "/transfers", maxAge: 120, stale: 600 },
  { prefix: "/teams", maxAge: 3_600, stale: 86_400 },
  { prefix: "/categories", maxAge: 300, stale: 3_600 },
  { prefix: "/sitemap", maxAge: 600, stale: 3_600 },
  // Kickoff times rarely move, but a live score must not sit in a cache for long.
  { prefix: "/fixtures", maxAge: 300, stale: 1_800 },
];

const UNCACHEABLE_PREFIXES = ["/health", "/search"];

/**
 * Public, unauthenticated API.
 * Every article query runs through the published-only predicate in the articles module;
 * drafts, reports in review, rejected and retracted articles are never reachable here.
 */
export function createPublicRoutes(db: Database) {
  return (
    new Elysia()
      .onAfterHandle(({ set, path }) => {
        // Public article data holds nothing reader-specific, so a shared cache is safe. Admin
        // routes never reach this handler; they are mounted separately and stay no-store.
        const route = path.replace(/^\/api\/v1/, "") || "/";
        if (UNCACHEABLE_PREFIXES.some((prefix) => route.startsWith(prefix))) {
          set.headers["cache-control"] = "no-store";
          return;
        }
        const policy = PUBLIC_CACHE_SECONDS.find((entry) => route.startsWith(entry.prefix));
        if (policy) {
          set.headers["cache-control"] =
            `public, s-maxage=${policy.maxAge}, stale-while-revalidate=${policy.stale}`;
        }
      })
      // A liveness check that only proved the process was running would report "ok" while the
      // newsroom was entirely unable to work, so both backing services are probed. The body names
      // which dependency is down but never how to reach it: no host, port or credential
      // (NFR-SEC-008). 503 when either is unreachable, so a load balancer can act on it.
      .get("/health", async ({ set }) => {
        const [database, redis] = await Promise.all([
          db
            .execute(sql`SELECT 1`)
            .then(() => true)
            .catch(() => false),
          checkRedisReachable().catch(() => false),
        ]);

        const healthy = database && redis;
        if (!healthy) {
          set.status = 503;
        }

        return {
          status: healthy ? ("ok" as const) : ("degraded" as const),
          service: "api" as const,
          app: APP_NAME,
          dependencies: { database, redis },
          timestamp: utcNowIso(),
        };
      })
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
      // Fixtures are optional: with no provider key the table stays empty and these return
      // empty lists, which is what lets the web surfaces hide themselves without a flag.
      .get("/fixtures", async () => {
        const [upcoming, results] = await Promise.all([
          listUpcomingFixtures(db, { limit: 30 }),
          listRecentResults(db, { limit: 20 }),
        ]);
        return { upcoming, results };
      })
      .get("/teams/:slug/fixtures", async ({ params }) => getTeamFixtureSummary(db, params.slug))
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
      })
  );
}
