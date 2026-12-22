import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { fetchTeamArticles, fetchTeams } from "../../../../features/public/api";
import { ArticleGrid, PaginationControls } from "../../../../features/public/components";
import { pageNumber, type SearchParams } from "../../../../features/public/page-params";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
}

async function findTeam(slug: string) {
  const { teams } = await fetchTeams();
  return teams.find((team) => team.slug === slug) ?? null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const team = await findTeam(slug);

  if (!team) {
    return { title: `Club not found — ${APP_NAME}` };
  }

  return {
    title: `${team.name} news — ${APP_NAME}`,
    description: `Published news, transfer reporting and analysis about ${team.name}.`,
    alternates: { canonical: `/clubs/${team.slug}` },
  };
}

export default async function ClubPage({ params, searchParams }: PageProps) {
  const [{ slug }, search] = await Promise.all([params, searchParams]);
  const team = await findTeam(slug);

  if (!team) {
    notFound();
  }

  const page = pageNumber(search);
  const { articles, pagination } = await fetchTeamArticles(slug, { page });

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
          {team.country ?? "Club"}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{team.name}</h1>
        <p className="text-sm text-zinc-500">
          {pagination.total} published {pagination.total === 1 ? "article" : "articles"}.
        </p>
      </header>

      <ArticleGrid
        articles={articles}
        emptyMessage={`No articles about ${team.name} have been published yet.`}
      />
      <PaginationControls pagination={pagination} basePath={`/clubs/${slug}`} />
    </div>
  );
}
