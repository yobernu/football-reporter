import { APP_NAME } from "@football-reporter/core";
import Link from "next/link";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/news/primitives";
import type { PublicTeam } from "@/features/public/types";

const PRIMARY_NAV = [
  { href: "/articles", label: "Latest" },
  { href: "/transfers", label: "Transfers" },
  { href: "/category/breaking-news", label: "Breaking" },
  { href: "/category/match-reports", label: "Match Reports" },
  { href: "/fixtures", label: "Fixtures" },
  { href: "/category/analysis", label: "Analysis" },
];

export function SiteHeader({ teams }: { teams: PublicTeam[] }) {
  return (
    <header className="bg-background/85 sticky top-0 z-50 border-b backdrop-blur-md">
      <Container width="full" className="flex h-16 items-center gap-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <span
            aria-hidden
            className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-[var(--radius-compact)] font-mono text-xs font-semibold"
          >
            FR
          </span>
          <span className="hidden text-sm font-semibold tracking-tight sm:inline">{APP_NAME}</span>
        </Link>

        <nav className="hidden flex-1 items-center gap-6 lg:flex" aria-label="Sections">
          {PRIMARY_NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-muted-foreground hover:text-foreground text-sm font-medium transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <form action="/search" className="hidden items-center gap-2 sm:flex">
            <label htmlFor="site-search" className="sr-only">
              Search articles
            </label>
            <div className="relative">
              <Search
                aria-hidden
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
              />
              <input
                id="site-search"
                type="search"
                name="q"
                placeholder="Search"
                className="bg-card placeholder:text-muted-foreground h-9 w-40 rounded-[var(--radius-compact)] border pr-3 pl-8 text-sm outline-none transition-colors focus-visible:border-ring lg:w-52"
              />
            </div>
          </form>

          <Button variant="ghost" size="icon" className="sm:hidden" asChild>
            <Link href="/search" aria-label="Search articles">
              <Search aria-hidden />
            </Link>
          </Button>

          <Button variant="ink" size="sm" asChild className="hidden sm:inline-flex">
            <Link href="/admin">Newsroom</Link>
          </Button>
        </div>
      </Container>

      {teams.length > 0 ? (
        <div className="border-t">
          <Container width="full">
            <nav
              className="scrollbar-none flex items-center gap-5 overflow-x-auto py-2.5"
              aria-label="Clubs"
            >
              <span className="eyebrow eyebrow-muted shrink-0">Clubs</span>
              {teams.map((team) => (
                <Link
                  key={team.slug}
                  href={`/clubs/${team.slug}`}
                  className="text-muted-foreground hover:text-primary shrink-0 text-xs font-medium whitespace-nowrap transition-colors"
                >
                  {team.shortName}
                </Link>
              ))}
              <Link
                href="/articles"
                className="text-muted-foreground hover:text-foreground ml-auto shrink-0 text-xs font-medium lg:hidden"
              >
                All news
              </Link>
            </nav>
          </Container>
        </div>
      ) : null}
    </header>
  );
}
