/**
 * The cache-tag vocabulary for the public site.
 *
 * It lives in `core` because two processes have to agree on it exactly: the web app tags each
 * cached read with these strings, and the worker names the same strings when it asks the web
 * app to purge after publishing. A typo on either side would not fail anything — it would just
 * quietly stop invalidating, and readers would sit on a stale article until its window expired.
 */

export const CACHE_TAGS = {
  home: "home",
  /** Every paginated index at once, so an article moving between pages still purges them. */
  articles: "articles",
  article: (slug: string) => `article:${slug}`,
  team: (slug: string) => `team:${slug}`,
  category: (slug: string) => `category:${slug}`,
  /** Slow-moving reference data: the category and club listings. */
  reference: "reference",
} as const;

export interface ArticleCacheSubject {
  slug: string;
  category?: string | null;
  teamSlugs?: readonly string[];
}

/** The tags to purge when one article is published, updated, corrected or retracted. */
export function tagsForArticle(subject: ArticleCacheSubject): string[] {
  return [
    ...new Set([
      CACHE_TAGS.home,
      CACHE_TAGS.articles,
      CACHE_TAGS.reference,
      CACHE_TAGS.article(subject.slug),
      ...(subject.category ? [CACHE_TAGS.category(subject.category)] : []),
      ...(subject.teamSlugs ?? []).map(CACHE_TAGS.team),
    ]),
  ];
}
