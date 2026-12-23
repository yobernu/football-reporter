import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import { ArticleGrid } from "@/components/news/article-card";
import { PaginationControls } from "@/components/news/pagination";
import { Eyebrow } from "@/components/news/primitives";
import { fetchArticles } from "@/features/public/api";
import { firstValue, pageNumber, type SearchParams } from "@/features/public/page-params";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Latest football news — ${APP_NAME}`,
  description: "Every published article, newest first.",
  alternates: { canonical: "/articles" },
};

export default async function ArticlesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const page = pageNumber(params);
  const category = firstValue(params, "category");
  const team = firstValue(params, "team");

  const { articles, pagination } = await fetchArticles({ page, category, team });

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <Eyebrow index={1}>Archive</Eyebrow>
        <h1 className="text-3xl font-semibold sm:text-4xl">
          Latest <span className="serif-accent text-primary">coverage</span>
        </h1>
        <p className="text-muted-foreground font-mono text-xs">
          {pagination.total} published {pagination.total === 1 ? "article" : "articles"}
        </p>
      </header>

      <ArticleGrid articles={articles} columns={3} />
      <PaginationControls
        pagination={pagination}
        basePath="/articles"
        extraParams={{ category, team }}
      />
    </div>
  );
}
