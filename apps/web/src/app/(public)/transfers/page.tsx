import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import { fetchTransfers } from "../../../features/public/api";
import { ArticleGrid, PaginationControls } from "../../../features/public/components";
import { firstValue, pageNumber, type SearchParams } from "../../../features/public/page-params";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Transfer news — ${APP_NAME}`,
  description:
    "Transfer reporting for the Premier League Big Six, labelled by how far each move has actually progressed and by how well it is sourced.",
  alternates: { canonical: "/transfers" },
};

export default async function TransfersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const page = pageNumber(params);
  const team = firstValue(params, "team");

  const { articles, pagination } = await fetchTransfers({ page, team });

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Transfers</h1>
        <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          Each story carries the stage the move has reached and how strongly it is sourced. A report
          is never described as a completed deal until a club has announced it.
        </p>
      </header>

      <ArticleGrid articles={articles} emptyMessage="No transfer stories published yet." />
      <PaginationControls pagination={pagination} basePath="/transfers" extraParams={{ team }} />
    </div>
  );
}
