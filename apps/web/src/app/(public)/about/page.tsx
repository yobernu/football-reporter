import { APP_NAME, BIG_SIX_CLUBS } from "@football-reporter/core";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: `About & editorial standards — ${APP_NAME}`,
  description:
    "How this AI-assisted newsroom sources, verifies, labels and corrects its football reporting.",
  alternates: { canonical: "/about" },
};

const STANDARDS = [
  {
    title: "Every article is built from published reporting",
    body: "Articles are drafted from publicly available feeds and official club channels. We do not use material behind paywalls, logins or CAPTCHAs, and we quote only short excerpts, always linked back to the original report.",
  },
  {
    title: "Claims are labelled by how well they are sourced",
    body: "Each article carries a confirmation label. 'Officially confirmed' means a club or governing body announced it. 'Confirmed' means several independent outlets reported it separately. Anything labelled 'reported', 'single-source report' or 'unconfirmed rumour' has not been confirmed, and we say so in the article itself.",
  },
  {
    title: "Syndication is not confirmation",
    body: "When several outlets republish the same original report, that counts as one source, not many. Independence is assessed before a story is treated as corroborated.",
  },
  {
    title: "AI drafts, people decide",
    body: "Articles are drafted with AI assistance. Every cited source is checked against our own records before publication, and no AI output is published without passing editorial validation. Stories that fail those checks are held for a human editor.",
  },
  {
    title: "We correct in public",
    body: "When an article is corrected, the correction and its reason stay on the page. When a story should not have run at all, it is retracted and removed from the site rather than quietly edited.",
  },
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">About {APP_NAME}</h1>
        <p className="text-base text-zinc-600 dark:text-zinc-400">
          {APP_NAME} is an AI-assisted newsroom covering{" "}
          {BIG_SIX_CLUBS.map((club) => club.name).join(", ")} and selected major global football
          news.
        </p>
      </header>

      <section className="space-y-6">
        <h2 className="text-sm font-semibold tracking-wider text-zinc-500 uppercase">
          Editorial standards
        </h2>
        {STANDARDS.map((standard) => (
          <article key={standard.title} className="space-y-1.5">
            <h3 className="text-lg font-semibold tracking-tight">{standard.title}</h3>
            <p className="text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
              {standard.body}
            </p>
          </article>
        ))}
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold">Spotted a mistake?</h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          If an article misstates a fact or misattributes a report, tell us which article and what
          is wrong. Corrections are published on the article itself with the reason for the change.
        </p>
      </section>
    </div>
  );
}
