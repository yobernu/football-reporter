import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArticleGrid } from "@/components/news/article-card";
import { PaginationControls } from "@/components/news/pagination";
import { Eyebrow } from "@/components/news/primitives";
import { Card } from "@/components/ui/card";
import { fetchTeamArticles, fetchTeams } from "@/features/public/api";
import { pageNumber, type SearchParams } from "@/features/public/page-params";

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
    <div className="space-y-8">
      <Card className="panel-ink flex-row items-center gap-5 border-transparent p-7">
        <span
          aria-hidden
          className="bg-primary text-primary-foreground flex size-14 shrink-0 items-center justify-center rounded-[var(--radius)] font-mono text-lg font-semibold"
        >
          {team.shortName.slice(0, 3)}
        </span>
        <div className="space-y-1.5">
          <Eyebrow>{team.country ?? "Club"}</Eyebrow>
          <h1 className="text-2xl font-semibold sm:text-3xl">{team.name}</h1>
          <p className="font-mono text-xs opacity-60">
            {pagination.total} published {pagination.total === 1 ? "article" : "articles"}
          </p>
        </div>
      </Card>

      <ArticleGrid
        articles={articles}
        columns={3}
        emptyMessage={`No articles about ${team.name} have been published yet.`}
      />
      <PaginationControls pagination={pagination} basePath={`/clubs/${slug}`} />
    </div>
  );
}
