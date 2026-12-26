import type { Metadata } from "next";
import { FixtureList } from "@/components/news/fixture-list";
import { Eyebrow, EmptyState, Section, SectionHeader } from "@/components/news/primitives";
import { fetchFixtures } from "@/features/public/api";

// Rendering is incremental: each fetch in `features/public/api.ts` declares its own window and
// cache tags, and `POST /api/revalidate` purges them the moment an article changes.

export const metadata: Metadata = {
  title: "Fixtures and results",
  description:
    "Premier League fixtures and results for the Big Six, with kickoff times in UTC and final scores as they are confirmed.",
  alternates: { canonical: "/fixtures" },
};

export default async function FixturesPage() {
  const { upcoming, results } = await fetchFixtures();

  // No provider key means no fixture data at all. Saying so is better than an empty page that
  // looks broken.
  if (upcoming.length === 0 && results.length === 0) {
    return (
      <div className="space-y-6">
        <header className="space-y-3">
          <Eyebrow>Matches</Eyebrow>
          <h1 className="text-3xl font-semibold sm:text-4xl">Fixtures and results</h1>
        </header>
        <EmptyState>Fixture data is not available on this deployment.</EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <header className="space-y-3">
        <Eyebrow>Matches</Eyebrow>
        <h1 className="text-3xl font-semibold sm:text-4xl">Fixtures and results</h1>
        <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed">
          Kickoff times are shown in UTC. Scores update on the hour, so a match in play may be
          behind the live state.
        </p>
      </header>

      <Section>
        <SectionHeader index={1} eyebrow="Upcoming" title="Next" accent="fixtures" />
        <FixtureList fixtures={upcoming} emptyMessage="No upcoming fixtures." />
      </Section>

      <Section>
        <SectionHeader index={2} eyebrow="Results" title="Recent" accent="results" />
        <FixtureList fixtures={results} emptyMessage="No results yet." />
      </Section>
    </div>
  );
}
