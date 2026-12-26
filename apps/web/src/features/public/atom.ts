import { absoluteUrl, SITE_NAME } from "./site";
import type { ArticleSummary } from "./types";

/**
 * Atom 1.0 output for the public article lists.
 *
 * Summary-only, with a link back to the article. The full body stays on our pages: the
 * attribution, the confirmation label and the correction notice are part of the story, and a
 * feed that strips them would be publishing the claim without the caveats that make it honest.
 */

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface AtomFeedInput {
  /** Feed title, without the site name; it is appended. */
  title: string;
  /** Site-relative path of the page this feed mirrors, e.g. `/clubs/arsenal`. */
  path: string;
  /** Site-relative path of the feed itself, e.g. `/clubs/arsenal/feed.xml`. */
  feedPath: string;
  articles: readonly ArticleSummary[];
}

export function buildAtomFeed({ title, path, feedPath, articles }: AtomFeedInput): string {
  const feedUrl = absoluteUrl(feedPath);
  const pageUrl = absoluteUrl(path);

  // A feed's `updated` must not be "now", or every poll looks like a change. The newest
  // article's timestamp is the real answer, and an empty feed falls back to the epoch.
  const timestamps = articles
    .map((article) => (article.publishedAt ? Date.parse(article.publishedAt) : Number.NaN))
    .filter((value) => Number.isFinite(value));
  const updated = new Date(timestamps.length > 0 ? Math.max(...timestamps) : 0).toISOString();

  const entries = articles
    .map((article) => {
      const url = absoluteUrl(`/articles/${article.slug}`);
      const published = article.publishedAt ?? updated;
      return `  <entry>
    <title>${escapeXml(article.title)}</title>
    <link rel="alternate" type="text/html" href="${escapeXml(url)}"/>
    <id>${escapeXml(url)}</id>
    <published>${escapeXml(published)}</published>
    <updated>${escapeXml(published)}</updated>
    <category term="${escapeXml(article.primaryCategory)}"/>
    <summary type="text">${escapeXml(article.summary)}</summary>
  </entry>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeXml(`${title} — ${SITE_NAME}`)}</title>
  <id>${escapeXml(feedUrl)}</id>
  <link rel="self" type="application/atom+xml" href="${escapeXml(feedUrl)}"/>
  <link rel="alternate" type="text/html" href="${escapeXml(pageUrl)}"/>
  <updated>${updated}</updated>
  <author><name>${escapeXml(SITE_NAME)}</name></author>
  <rights>Summaries only. Each article links to its original sources.</rights>
${entries}
</feed>
`;
}

/** The headers every feed route returns. */
export const ATOM_HEADERS = {
  "Content-Type": "application/atom+xml; charset=utf-8",
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=1800",
} as const;

export const FEED_PAGE_SIZE = 30;
