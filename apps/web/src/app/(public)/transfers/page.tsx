import type { Metadata } from "next";
import { ArticleGrid } from "@/components/news/article-card";
import { PaginationControls } from "@/components/news/pagination";
import { Eyebrow } from "@/components/news/primitives";
import { Card } from "@/components/ui/card";
import { fetchTransfers } from "@/features/public/api";
import { firstValue, pageNumber, type SearchParams } from "@/features/public/page-params";

// Rendering is incremental: each fetch in `features/public/api.ts` declares its own window and
// cache tags, and `POST /api/revalidate` purges them the moment an article changes.

export const metadata: Metadata = {
  title: "Transfer news",
  description:
    "Transfer reporting for the Premier League Big Six, labelled by how far each move has actually progressed and by how well it is sourced.",
  alternates: { canonical: "/transfers" },
};

const STAGES = [
  "Rumour",
  "Club interest",
  "In negotiations",
  "Agreement reported",
  "Medical",
  "Officially announced",
];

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
    <div className="space-y-8">
      <header className="space-y-3">
        <Eyebrow index={1}>Transfers</Eyebrow>
        <h1 className="text-3xl font-semibold sm:text-4xl">
          Every move, with the <span className="serif-accent text-primary">receipts</span>
        </h1>
        <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed">
          A report is never described as a completed deal until a club has announced it. Each story
          shows the stage the move has reached and how strongly it is sourced.
        </p>
      </header>

      <Card className="p-5">
        <p className="eyebrow eyebrow-muted">How we label a move</p>
        <ol className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-xs">
          {STAGES.map((stage, index) => (
            <li key={stage} className="flex items-center gap-2">
              <span className="text-muted-foreground font-mono text-[0.65rem]">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="font-medium">{stage}</span>
              {index < STAGES.length - 1 ? (
                <span aria-hidden className="text-border">
                  /
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </Card>

      <ArticleGrid
        articles={articles}
        columns={3}
        emptyMessage="No transfer stories published yet."
      />
      <PaginationControls pagination={pagination} basePath="/transfers" extraParams={{ team }} />
    </div>
  );
}
