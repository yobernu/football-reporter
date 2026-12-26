import { API_BASE_URL } from "../../lib/api-client";
import { CACHE_TAGS, REVALIDATE_SECONDS } from "./cache";
import type {
  ArticleDetailResponse,
  ArticleListResponse,
  ArticleSearchResponse,
  CategoriesResponse,
  FixturesResponse,
  HomeResponse,
  SitemapResponse,
  TeamFixtureSummary,
  TeamsResponse,
} from "./types";

interface CacheOptions {
  revalidate: number;
  tags: string[];
}

/**
 * Server-side reads of the public API.
 * `notFound` is returned as `null` so pages can call Next's `notFound()` themselves,
 * and every other failure degrades to an empty payload rather than a crashed page.
 *
 * Each read declares how long it may be served stale and which tags purge it. A failure is
 * deliberately not cached — returning null under a 5-minute window would pin an API blip onto
 * the page for five minutes.
 */
async function getJson<T>(path: string, cache: CacheOptions): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      next: { revalidate: cache.revalidate, tags: cache.tags },
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

const EMPTY_LIST: ArticleListResponse = {
  articles: [],
  pagination: { page: 1, pageSize: 20, total: 0 },
};

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : "";
}

export interface ArticleListParams {
  category?: string;
  team?: string;
  page?: number;
  pageSize?: number;
}

export async function fetchHome(): Promise<HomeResponse> {
  return (
    (await getJson<HomeResponse>("/home", {
      revalidate: REVALIDATE_SECONDS.home,
      tags: [CACHE_TAGS.home],
    })) ?? {
      lead: null,
      latest: [],
      breaking: [],
      transfers: [],
      analysis: [],
    }
  );
}

export async function fetchArticles(params: ArticleListParams = {}): Promise<ArticleListResponse> {
  return (
    (await getJson<ArticleListResponse>(`/articles${query({ ...params })}`, {
      revalidate: REVALIDATE_SECONDS.list,
      tags: [
        CACHE_TAGS.articles,
        ...(params.category ? [CACHE_TAGS.category(params.category)] : []),
        ...(params.team ? [CACHE_TAGS.team(params.team)] : []),
      ],
    })) ?? EMPTY_LIST
  );
}

export async function fetchArticle(slug: string): Promise<ArticleDetailResponse | null> {
  return getJson<ArticleDetailResponse>(`/articles/${encodeURIComponent(slug)}`, {
    revalidate: REVALIDATE_SECONDS.article,
    tags: [CACHE_TAGS.article(slug)],
  });
}

export async function fetchRelatedArticles(slug: string): Promise<ArticleListResponse> {
  return (
    (await getJson<ArticleListResponse>(`/articles/${encodeURIComponent(slug)}/related`, {
      revalidate: REVALIDATE_SECONDS.article,
      tags: [CACHE_TAGS.article(slug), CACHE_TAGS.articles],
    })) ?? EMPTY_LIST
  );
}

export async function fetchTransfers(params: ArticleListParams = {}): Promise<ArticleListResponse> {
  return (
    (await getJson<ArticleListResponse>(`/transfers${query({ ...params })}`, {
      revalidate: REVALIDATE_SECONDS.list,
      tags: [CACHE_TAGS.articles, CACHE_TAGS.category("transfers")],
    })) ?? EMPTY_LIST
  );
}

export async function fetchTeamArticles(
  slug: string,
  params: ArticleListParams = {},
): Promise<ArticleListResponse> {
  return (
    (await getJson<ArticleListResponse>(
      `/teams/${encodeURIComponent(slug)}/articles${query({ ...params })}`,
      { revalidate: REVALIDATE_SECONDS.list, tags: [CACHE_TAGS.team(slug)] },
    )) ?? EMPTY_LIST
  );
}

export async function fetchCategoryArticles(
  slug: string,
  params: ArticleListParams = {},
): Promise<ArticleListResponse> {
  return (
    (await getJson<ArticleListResponse>(
      `/categories/${encodeURIComponent(slug)}/articles${query({ ...params })}`,
      { revalidate: REVALIDATE_SECONDS.list, tags: [CACHE_TAGS.category(slug)] },
    )) ?? EMPTY_LIST
  );
}

export async function searchArticles(
  q: string,
  params: ArticleListParams = {},
): Promise<ArticleSearchResponse> {
  // Search is never cached: the query space is unbounded, so each distinct phrase would pin
  // its own entry, and a reader searching for a story expects the newest answer.
  const result = await getJson<ArticleSearchResponse>(`/search${query({ q, ...params })}`, {
    revalidate: 0,
    tags: [],
  });
  return result ?? { query: q, ...EMPTY_LIST };
}

export async function fetchCategories(): Promise<CategoriesResponse> {
  return (
    (await getJson<CategoriesResponse>("/categories", {
      revalidate: REVALIDATE_SECONDS.reference,
      tags: [CACHE_TAGS.reference, CACHE_TAGS.articles],
    })) ?? { categories: [] }
  );
}

export async function fetchTeams(): Promise<TeamsResponse> {
  return (
    (await getJson<TeamsResponse>("/teams", {
      revalidate: REVALIDATE_SECONDS.reference,
      tags: [CACHE_TAGS.reference],
    })) ?? { teams: [] }
  );
}

export async function fetchSitemap(): Promise<SitemapResponse> {
  return (
    (await getJson<SitemapResponse>("/sitemap", {
      revalidate: REVALIDATE_SECONDS.list,
      tags: [CACHE_TAGS.articles, CACHE_TAGS.reference],
    })) ?? { articles: [], teams: [], categories: [] }
  );
}

/**
 * Fixtures degrade to empty rather than failing: with no `FOOTBALL_DATA_API_KEY` the table is
 * empty and every fixtures surface hides itself, so the feature never blocks a deploy.
 */
export async function fetchFixtures(): Promise<FixturesResponse> {
  return (
    (await getJson<FixturesResponse>("/fixtures", {
      revalidate: REVALIDATE_SECONDS.list,
      tags: [CACHE_TAGS.reference],
    })) ?? { upcoming: [], results: [] }
  );
}

export async function fetchTeamFixtures(slug: string): Promise<TeamFixtureSummary> {
  return (
    (await getJson<TeamFixtureSummary>(`/teams/${encodeURIComponent(slug)}/fixtures`, {
      revalidate: REVALIDATE_SECONDS.list,
      tags: [CACHE_TAGS.team(slug), CACHE_TAGS.reference],
    })) ?? { next: null, last: null }
  );
}
