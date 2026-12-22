import { APP_NAME, EDITORIAL_CATEGORIES } from "@football-reporter/core";
import type { Metadata } from "next";
import { fetchTeams, searchArticles } from "../../../features/public/api";
import { ArticleGrid, PaginationControls } from "../../../features/public/components";
import { firstValue, pageNumber, type SearchParams } from "../../../features/public/page-params";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Search — ${APP_NAME}`,
  description: "Search published football articles by keyword, club and category.",
  robots: { index: false },
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const q = (firstValue(params, "q") ?? "").trim();
  const category = firstValue(params, "category") ?? "";
  const team = firstValue(params, "team") ?? "";
  const page = pageNumber(params);

  const { teams } = await fetchTeams();
  const result = q
    ? await searchArticles(q, { page, category: category || undefined, team: team || undefined })
    : null;

  const selectClass =
    "rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Search</h1>
      </header>

      <form action="/search" className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor="q" className="text-xs font-medium text-zinc-500">
            Keywords
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Player, club, competition…"
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="category" className="text-xs font-medium text-zinc-500">
            Category
          </label>
          <select id="category" name="category" defaultValue={category} className={selectClass}>
            <option value="">All categories</option>
            {EDITORIAL_CATEGORIES.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="team" className="text-xs font-medium text-zinc-500">
            Club
          </label>
          <select id="team" name="team" defaultValue={team} className={selectClass}>
            <option value="">All clubs</option>
            {teams.map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          className="rounded-md bg-zinc-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          Search
        </button>
      </form>

      {result ? (
        <>
          <p className="text-sm text-zinc-500">
            {result.pagination.total} {result.pagination.total === 1 ? "result" : "results"} for
            &ldquo;{result.query}&rdquo;
          </p>
          <ArticleGrid
            articles={result.articles}
            emptyMessage="No published articles match that search."
          />
          <PaginationControls
            pagination={result.pagination}
            basePath="/search"
            extraParams={{ q, category, team }}
          />
        </>
      ) : (
        <p className="text-sm text-zinc-500">Enter a keyword to search published articles.</p>
      )}
    </div>
  );
}
