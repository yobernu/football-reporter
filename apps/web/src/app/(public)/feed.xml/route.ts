import { fetchArticles } from "@/features/public/api";
import { ATOM_HEADERS, buildAtomFeed, FEED_PAGE_SIZE } from "@/features/public/atom";

export async function GET(): Promise<Response> {
  const { articles } = await fetchArticles({ pageSize: FEED_PAGE_SIZE });

  return new Response(
    buildAtomFeed({
      title: "Latest football news",
      path: "/articles",
      feedPath: "/feed.xml",
      articles,
    }),
    { headers: ATOM_HEADERS },
  );
}
