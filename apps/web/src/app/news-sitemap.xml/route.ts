import { fetchSitemap } from "@/features/public/api";
import { absoluteUrl, SITE_NAME } from "@/features/public/site";

/**
 * Google News sitemap.
 *
 * Separate from `sitemap.xml` because the news schema is a different contract: it carries only
 * the last 48 hours, and Google ignores — and will warn about — older entries. The main sitemap
 * keeps the full archive.
 */

const NEWS_WINDOW_HOURS = 48;
const MAX_ENTRIES = 1_000;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET(): Promise<Response> {
  const { articles } = await fetchSitemap();
  const cutoff = Date.now() - NEWS_WINDOW_HOURS * 60 * 60 * 1_000;

  const recent = articles
    .filter((article) => {
      const published = article.publishedAt ? Date.parse(article.publishedAt) : Number.NaN;
      return Number.isFinite(published) && published >= cutoff;
    })
    .slice(0, MAX_ENTRIES);

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${recent
  .map(
    (article) => `  <url>
    <loc>${escapeXml(absoluteUrl(`/articles/${article.slug}`))}</loc>
    <news:news>
      <news:publication>
        <news:name>${escapeXml(SITE_NAME)}</news:name>
        <news:language>en</news:language>
      </news:publication>
      <news:publication_date>${escapeXml(article.publishedAt ?? "")}</news:publication_date>
    </news:news>
  </url>`,
  )
  .join("\n")}
</urlset>
`;

  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600",
    },
  });
}
