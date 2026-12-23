import { APP_NAME, EDITORIAL_CATEGORIES } from "@football-reporter/core";
import { Search as SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import { ArticleGrid } from "@/components/news/article-card";
import { PaginationControls } from "@/components/news/pagination";
import { Eyebrow } from "@/components/news/primitives";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { fetchTeams, searchArticles } from "@/features/public/api";
import { firstValue, pageNumber, type SearchParams } from "@/features/public/page-params";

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

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <Eyebrow index={1}>Search</Eyebrow>
        <h1 className="text-3xl font-semibold sm:text-4xl">
          Find a <span className="serif-accent text-primary">story</span>
        </h1>
      </header>

      {/* A plain GET form: it works before any JavaScript loads. */}
      <Card className="p-5">
        <form action="/search" className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <label htmlFor="q" className="eyebrow eyebrow-muted">
              Keywords
            </label>
            <Input
              id="q"
              name="q"
              type="search"
              defaultValue={q}
              placeholder="Player, club, competition…"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="category" className="eyebrow eyebrow-muted">
              Category
            </label>
            <Select id="category" name="category" defaultValue={category}>
              <option value="">All categories</option>
              {EDITORIAL_CATEGORIES.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="team" className="eyebrow eyebrow-muted">
              Club
            </label>
            <Select id="team" name="team" defaultValue={team}>
              <option value="">All clubs</option>
              {teams.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </Select>
          </div>

          <Button type="submit">
            <SearchIcon aria-hidden />
            Search
          </Button>
        </form>
      </Card>

      {result ? (
        <div className="space-y-6">
          <p className="text-muted-foreground font-mono text-xs">
            {result.pagination.total} {result.pagination.total === 1 ? "result" : "results"} for
            &ldquo;{result.query}&rdquo;
          </p>
          <ArticleGrid
            articles={result.articles}
            columns={3}
            emptyMessage="No published articles match that search."
          />
          <PaginationControls
            pagination={result.pagination}
            basePath="/search"
            extraParams={{ q, category, team }}
          />
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          Enter a keyword to search published articles.
        </p>
      )}
    </div>
  );
}
