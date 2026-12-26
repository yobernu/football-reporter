import { APP_NAME, EDITORIAL_CATEGORIES } from "@football-reporter/core";
import Link from "next/link";
import { Container, Eyebrow } from "@/components/news/primitives";
import type { PublicTeam } from "@/features/public/types";

export function SiteFooter({ teams }: { teams: PublicTeam[] }) {
  return (
    <footer className="panel-ink mt-auto">
      <Container width="full" className="py-14">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          <div className="space-y-3">
            <Eyebrow className="text-primary">{APP_NAME}</Eyebrow>
            <p className="max-w-sm text-sm leading-relaxed opacity-70">
              An AI-assisted newsroom. Every article is drafted from published source reporting,
              checked against the sources it cites, and labelled with how well the claim is
              confirmed.
            </p>
          </div>

          <nav className="space-y-3" aria-label="Sections">
            <Eyebrow muted>Sections</Eyebrow>
            <ul className="space-y-2 text-sm">
              {EDITORIAL_CATEGORIES.slice(0, 6).map((category) => (
                <li key={category.slug}>
                  <Link
                    href={`/category/${category.slug}`}
                    className="opacity-70 transition-opacity hover:opacity-100"
                  >
                    {category.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav className="space-y-3" aria-label="Clubs and information">
            <Eyebrow muted>Clubs</Eyebrow>
            <ul className="space-y-2 text-sm">
              {teams.map((team) => (
                <li key={team.slug}>
                  <Link
                    href={`/clubs/${team.slug}`}
                    className="opacity-70 transition-opacity hover:opacity-100"
                  >
                    {team.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs opacity-60">
          <p>{APP_NAME} — Premier League Big Six coverage, AI-assisted and source-checked.</p>
          <div className="flex items-center gap-5">
            <Link href="/about" className="hover:opacity-100">
              Editorial standards
            </Link>
            <a href="/feed.xml" className="hover:opacity-100">
              Atom feed
            </a>
            <Link href="/admin" className="hover:opacity-100">
              Newsroom console
            </Link>
          </div>
        </div>
      </Container>
    </footer>
  );
}
