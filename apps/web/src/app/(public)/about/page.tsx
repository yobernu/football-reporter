import { APP_NAME, BIG_SIX_CLUBS } from "@football-reporter/core";
import type { Metadata } from "next";
import { Container, Eyebrow, Section } from "@/components/news/primitives";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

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
    <Container width="prose" className="px-0">
      <Section>
        <Eyebrow index={1}>About</Eyebrow>
        <h1 className="mt-3 text-3xl font-semibold sm:text-4xl">
          An AI-assisted newsroom that shows its{" "}
          <span className="serif-accent text-primary">working</span>
        </h1>
        <p className="text-muted-foreground mt-4 text-base leading-relaxed">
          {APP_NAME} covers {BIG_SIX_CLUBS.map((club) => club.name).join(", ")} and selected major
          global football news.
        </p>
      </Section>

      <Separator />

      <Section className="pt-12">
        <Eyebrow index={2} className="mb-6">
          Editorial standards
        </Eyebrow>
        <div className="space-y-8">
          {STANDARDS.map((standard, index) => (
            <article key={standard.title} className="flex gap-5">
              <span className="text-muted-foreground mt-1 shrink-0 font-mono text-xs">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="space-y-2">
                <h2 className="text-lg font-semibold">{standard.title}</h2>
                <p className="text-muted-foreground text-sm leading-relaxed">{standard.body}</p>
              </div>
            </article>
          ))}
        </div>
      </Section>

      <Card className="panel-ink border-transparent p-6">
        <p className="eyebrow">Spotted a mistake?</p>
        <p className="mt-2 text-sm leading-relaxed opacity-80">
          If an article misstates a fact or misattributes a report, tell us which article and what
          is wrong. Corrections are published on the article itself with the reason for the change.
        </p>
      </Card>
    </Container>
  );
}
