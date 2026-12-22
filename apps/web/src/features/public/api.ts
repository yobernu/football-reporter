import { API_BASE_URL } from "../../lib/api-client";
import type {
  ArticleDetailResponse,
  ArticleListResponse,
  ArticleSearchResponse,
  CategoriesResponse,
  HomeResponse,
  SitemapResponse,
  TeamsResponse,
} from "./types";

/**
 * Server-side reads of the public API.
 * `notFound` is returned as `null` so pages can call Next's `notFound()` themselves,
 * and every other failure degrades to an empty payload rather than a crashed page.
 */
async function getJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      cache: "no-store",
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
    (await getJson<HomeResponse>("/home")) ?? {
      lead: null,
      latest: [],
      breaking: [],
      transfers: [],
      analysis: [],
    }
  );
}

export async function fetchArticles(params: ArticleListParams = {}): Promise<ArticleListResponse> {
  return (await getJson<ArticleListResponse>(`/articles${query({ ...params })}`)) ?? EMPTY_LIST;
}

export async function fetchArticle(slug: string): Promise<ArticleDetailResponse | null> {
  return getJson<ArticleDetailResponse>(`/articles/${encodeURIComponent(slug)}`);
}

export async function fetchRelatedArticles(slug: string): Promise<ArticleListResponse> {
  return (
    (await getJson<ArticleListResponse>(`/articles/${encodeURIComponent(slug)}/related`)) ??
    EMPTY_LIST
  );
}

export async function fetchTransfers(params: ArticleListParams = {}): Promise<ArticleListResponse> {
  return (await getJson<ArticleListResponse>(`/transfers${query({ ...params })}`)) ?? EMPTY_LIST;
}

export async function fetchTeamArticles(
  slug: string,
  params: ArticleListParams = {},
): Promise<ArticleListResponse> {
  return (
    (await getJson<ArticleListResponse>(
      `/teams/${encodeURIComponent(slug)}/articles${query({ ...params })}`,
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
    )) ?? EMPTY_LIST
  );
}

export async function searchArticles(
  q: string,
  params: ArticleListParams = {},
): Promise<ArticleSearchResponse> {
  const result = await getJson<ArticleSearchResponse>(`/search${query({ q, ...params })}`);
  return result ?? { query: q, ...EMPTY_LIST };
}

export async function fetchCategories(): Promise<CategoriesResponse> {
  return (await getJson<CategoriesResponse>("/categories")) ?? { categories: [] };
}

export async function fetchTeams(): Promise<TeamsResponse> {
  return (await getJson<TeamsResponse>("/teams")) ?? { teams: [] };
}

export async function fetchSitemap(): Promise<SitemapResponse> {
  return (
    (await getJson<SitemapResponse>("/sitemap")) ?? { articles: [], teams: [], categories: [] }
  );
}
