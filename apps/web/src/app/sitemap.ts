import type { MetadataRoute } from "next";
import { fetchSitemap } from "../features/public/api";

export const dynamic = "force-dynamic";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:31302";

/** Only published articles are listed; the API's sitemap feed applies the published-only filter. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { articles, teams, categories } = await fetchSitemap();

  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "hourly", priority: 1 },
    { url: `${SITE_URL}/articles`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE_URL}/transfers`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE_URL}/fixtures`, changeFrequency: "daily", priority: 0.6 },
    { url: `${SITE_URL}/about`, changeFrequency: "yearly", priority: 0.3 },
  ];

  return [
    ...staticEntries,
    ...categories.map((category) => ({
      url: `${SITE_URL}/category/${category.slug}`,
      changeFrequency: "daily" as const,
      priority: 0.6,
    })),
    ...teams.map((team) => ({
      url: `${SITE_URL}/clubs/${team.slug}`,
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
    ...articles.map((article) => ({
      url: `${SITE_URL}/articles/${article.slug}`,
      lastModified: article.updatedAt ?? article.publishedAt ?? undefined,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
  ];
}
