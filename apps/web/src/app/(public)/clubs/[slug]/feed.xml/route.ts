import { fetchTeamArticles, fetchTeams } from "@/features/public/api";
import { ATOM_HEADERS, buildAtomFeed, FEED_PAGE_SIZE } from "@/features/public/atom";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const { teams } = await fetchTeams();
  const team = teams.find((candidate) => candidate.slug === slug);

  if (!team) {
    return new Response("Not found", { status: 404 });
  }

  const { articles } = await fetchTeamArticles(slug, { pageSize: FEED_PAGE_SIZE });

  return new Response(
    buildAtomFeed({
      title: `${team.name} news`,
      path: `/clubs/${team.slug}`,
      feedPath: `/clubs/${team.slug}/feed.xml`,
      articles,
    }),
    { headers: ATOM_HEADERS },
  );
}
