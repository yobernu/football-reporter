import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import { fetchHome } from "../../features/public/api";
import { ArticleCard, ArticleGrid, SectionHeading } from "../../features/public/components";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${APP_NAME} — Premier League Big Six news, transfers and analysis`,
  description:
    "Breaking news, transfer updates and analysis for Arsenal, Chelsea, Liverpool, Manchester City, Manchester United and Tottenham Hotspur, with every claim attributed to its original source.",
};

export default async function HomePage() {
  const { lead, latest, breaking, transfers, analysis } = await fetchHome();

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        {lead ? (
          <ArticleCard article={lead} variant="lead" />
        ) : (
          <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
            <h1 className="text-2xl font-semibold tracking-tight">{APP_NAME}</h1>
            <p className="mt-2 text-sm text-zinc-500">
              No articles have been published yet. Stories are published once their evidence has
              been verified and an editor has approved the report.
            </p>
          </div>
        )}
      </section>

      <div className="grid gap-10 lg:grid-cols-[2fr_1fr]">
        <section className="space-y-4">
          <SectionHeading title="Latest" href="/articles" />
          <ArticleGrid articles={latest} />
        </section>

        <aside className="space-y-8">
          <section className="space-y-2">
            <SectionHeading title="Breaking" href="/category/breaking-news" />
            {breaking.length > 0 ? (
              <ul>
                {breaking.map((article) => (
                  <ArticleCard key={article.id} article={article} variant="compact" />
                ))}
              </ul>
            ) : (
              <p className="py-3 text-sm text-zinc-500">Nothing breaking right now.</p>
            )}
          </section>

          <section className="space-y-2">
            <SectionHeading title="Transfers" href="/transfers" />
            {transfers.length > 0 ? (
              <ul>
                {transfers.map((article) => (
                  <ArticleCard key={article.id} article={article} variant="compact" />
                ))}
              </ul>
            ) : (
              <p className="py-3 text-sm text-zinc-500">No transfer stories published yet.</p>
            )}
          </section>

          <section className="space-y-2">
            <SectionHeading title="Analysis" href="/category/analysis" />
            {analysis.length > 0 ? (
              <ul>
                {analysis.map((article) => (
                  <ArticleCard key={article.id} article={article} variant="compact" />
                ))}
              </ul>
            ) : (
              <p className="py-3 text-sm text-zinc-500">No analysis published yet.</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
