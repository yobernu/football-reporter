import { APP_NAME } from "@football-reporter/core";
import Link from "next/link";
import type { ReactNode } from "react";
import { fetchTeams } from "../../features/public/api";

const PRIMARY_NAV = [
  { href: "/articles", label: "Latest" },
  { href: "/transfers", label: "Transfers" },
  { href: "/category/breaking-news", label: "Breaking" },
  { href: "/category/match-reports", label: "Match Reports" },
  { href: "/category/analysis", label: "Analysis" },
];

export default async function PublicLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { teams } = await fetchTeams();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-4">
          <Link href="/" className="text-lg font-bold tracking-tight">
            {APP_NAME}
          </Link>

          <nav className="flex flex-1 flex-wrap items-center gap-4 text-sm" aria-label="Sections">
            {PRIMARY_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <form action="/search" className="flex items-center gap-2">
            <label htmlFor="site-search" className="sr-only">
              Search articles
            </label>
            <input
              id="site-search"
              type="search"
              name="q"
              placeholder="Search"
              className="w-36 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 sm:w-48"
            />
            <button
              type="submit"
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            >
              Go
            </button>
          </form>
        </div>

        {teams.length > 0 ? (
          <div className="border-t border-zinc-100 dark:border-zinc-900">
            <nav
              className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-6 py-2 text-xs"
              aria-label="Clubs"
            >
              <span className="font-semibold tracking-wider text-zinc-400 uppercase">Clubs</span>
              {teams.map((team) => (
                <Link
                  key={team.slug}
                  href={`/clubs/${team.slug}`}
                  className="text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  {team.shortName}
                </Link>
              ))}
            </nav>
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>

      <footer className="border-t border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 text-xs text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-xl">
            {APP_NAME} drafts articles with AI assistance from published source reporting. Every
            article is checked against its cited sources before publication and links back to the
            original reports.
          </p>
          <div className="flex items-center gap-4">
            <Link href="/about" className="hover:underline">
              About &amp; editorial standards
            </Link>
            <Link href="/admin" className="hover:underline">
              Editorial console
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
