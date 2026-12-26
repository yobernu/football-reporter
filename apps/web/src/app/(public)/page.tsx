import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import { ArticleGrid, ArticleList, LeadArticleCard } from "@/components/news/article-card";
import { Eyebrow, Section, SectionHeader } from "@/components/news/primitives";
import { Card } from "@/components/ui/card";
import { fetchHome } from "@/features/public/api";

// Rendering is incremental: each fetch in `features/public/api.ts` declares its own window and
// cache tags, and `POST /api/revalidate` purges them the moment an article changes.

export const metadata: Metadata = {
  // `absolute` so the root layout's "%s — AI Football Reporter" template does not repeat the
  // name on the one page whose title already leads with it.
  title: { absolute: `${APP_NAME} — Premier League Big Six news, transfers and analysis` },
  alternates: { canonical: "/" },
  description:
    "Breaking news, transfer updates and analysis for Arsenal, Chelsea, Liverpool, Manchester City, Manchester United and Tottenham Hotspur, with every claim attributed to its original source.",
};

export default async function HomePage() {
  const { lead, latest, breaking, transfers, analysis } = await fetchHome();

  return (
    <div>
      <Section>
        <div className="mb-7 space-y-3">
          <Eyebrow index={1}>The front page</Eyebrow>
          <h1 className="max-w-3xl text-3xl font-semibold sm:text-4xl">
            Football news, labelled by
            <span className="serif-accent text-primary"> how well it is sourced.</span>
          </h1>
        </div>

        {lead ? (
          <LeadArticleCard article={lead} />
        ) : (
          <Card className="px-6 py-16 text-center">
            <h2 className="text-xl font-semibold">Nothing published yet</h2>
            <p className="text-muted-foreground mx-auto mt-2 max-w-md text-sm">
              Stories appear here once their evidence has been verified and an editor has approved
              the report.
            </p>
          </Card>
        )}
      </Section>

      <div className="grid gap-x-12 gap-y-0 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Section>
            <SectionHeader
              index={2}
              eyebrow="Latest"
              title="Fresh off the"
              accent="wire"
              href="/articles"
            />
            <ArticleGrid articles={latest} />
          </Section>

          <Section>
            <SectionHeader
              index={3}
              eyebrow="Transfers"
              title="Moves, and how far they have"
              accent="actually got"
              description="Each story carries the stage the move has reached. Nothing is called a done deal until a club announces it."
              href="/transfers"
            />
            <ArticleGrid articles={transfers} columns={3} />
          </Section>
        </div>

        <aside className="min-w-0 lg:border-l lg:pl-12">
          <Section>
            <SectionHeader
              index={4}
              eyebrow="Breaking"
              title="Right now"
              href="/category/breaking-news"
            />
            <ArticleList articles={breaking} numbered emptyMessage="Nothing breaking right now." />
          </Section>

          <Section>
            <SectionHeader
              index={5}
              eyebrow="Analysis"
              title="Longer reads"
              href="/category/analysis"
            />
            <ArticleList articles={analysis} emptyMessage="No analysis published yet." />
          </Section>
        </aside>
      </div>
    </div>
  );
}
