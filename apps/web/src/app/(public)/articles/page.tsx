import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import { fetchArticles } from "../../../features/public/api";
import { ArticleGrid, PaginationControls } from "../../../features/public/components";
import { firstValue, pageNumber, type SearchParams } from "../../../features/public/page-params";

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
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Latest</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {pagination.total} published {pagination.total === 1 ? "article" : "articles"}.
        </p>
      </header>

      <ArticleGrid articles={articles} />
      <PaginationControls
        pagination={pagination}
        basePath="/articles"
        extraParams={{ category, team }}
      />
    </div>
  );
}
