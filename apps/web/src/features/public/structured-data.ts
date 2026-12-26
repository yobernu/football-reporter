import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "./site";
import type { ArticleDetailResponse } from "./types";

/**
 * JSON-LD payloads for the public pages.
 *
 * Plain data, separate from the components that render it, so the exact shape handed to
 * crawlers can be asserted in a test. Every field comes from what the public API already
 * serves, so this can never disclose something the page itself does not: no evidence notes, no
 * draft state, no internal identifiers (FR-WEB-014).
 */

export const PUBLISHER = {
  "@type": "Organization",
  name: SITE_NAME,
  url: SITE_URL,
  logo: { "@type": "ImageObject", url: absoluteUrl("/artwork/club-news.svg") },
} as const;

export function buildWebSiteJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}/search?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildOrganizationJsonLd(): Record<string, unknown> {
  return { "@context": "https://schema.org", ...PUBLISHER };
}

export function buildNewsArticleJsonLd(detail: ArticleDetailResponse): Record<string, unknown> {
  const { article, sources, teams } = detail;
  const url = absoluteUrl(`/articles/${article.slug}`);
  const modified = article.updatedAt ?? article.publishedAt;

  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    headline: article.title,
    description: article.summary,
    articleSection: article.primaryCategory,
    inLanguage: "en-GB",
    ...(article.publishedAt ? { datePublished: article.publishedAt } : {}),
    // Meaningful now that a published story is updated in place rather than duplicated.
    ...(modified ? { dateModified: modified } : {}),
    ...(article.leadImageUrl ? { image: [absoluteUrl(article.leadImageUrl)] } : {}),
    publisher: PUBLISHER,
    // The newsroom is machine-assisted and says so here as well as on the page.
    author: { "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/about") },
    ...(sources.length > 0
      ? {
          citation: sources.map((source) => ({
            "@type": "CreativeWork",
            name: source.originalTitle,
            url: source.originalUrl,
            publisher: { "@type": "Organization", name: source.sourceName },
            ...(source.publishedAt ? { datePublished: source.publishedAt } : {}),
          })),
        }
      : {}),
    ...(teams.length > 0
      ? {
          about: teams.map((team) => ({
            "@type": "SportsTeam",
            name: team.name,
            url: absoluteUrl(`/clubs/${team.slug}`),
          })),
        }
      : {}),
  };
}

export interface Crumb {
  name: string;
  path: string;
}

export function buildBreadcrumbJsonLd(trail: readonly Crumb[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  };
}

/**
 * Serializes a payload for a `<script type="application/ld+json">` body.
 *
 * `<` is escaped so a headline containing "</script>" cannot close the tag early — the one way
 * feed-derived text could escape this context.
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
