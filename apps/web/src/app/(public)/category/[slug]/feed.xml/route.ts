import { EDITORIAL_CATEGORIES } from "@football-reporter/core";
import { fetchCategoryArticles } from "@/features/public/api";
import { ATOM_HEADERS, buildAtomFeed, FEED_PAGE_SIZE } from "@/features/public/atom";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const category = EDITORIAL_CATEGORIES.find((candidate) => candidate.slug === slug);

  if (!category) {
    return new Response("Not found", { status: 404 });
  }

  const { articles } = await fetchCategoryArticles(slug, { pageSize: FEED_PAGE_SIZE });

  return new Response(
    buildAtomFeed({
      title: category.name,
      path: `/category/${category.slug}`,
      feedPath: `/category/${category.slug}/feed.xml`,
      articles,
    }),
    { headers: ATOM_HEADERS },
  );
}
