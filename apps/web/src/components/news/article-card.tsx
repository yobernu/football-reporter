import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ArticleImage, ImageCredit } from "@/components/news/article-image";
import { ConfirmationBadge, CorrectedBadge } from "@/components/news/confirmation-badge";
import { EmptyState } from "@/components/news/primitives";
import { categoryName, relativeTime, transferStageLabel } from "@/features/public/formatting";
import type { ArticleSummary } from "@/features/public/types";
import { cn } from "@/lib/utils";

/** Category + stage + correction, in one line, identical on every surface. */
function ArticleMeta({ article, className }: { article: ArticleSummary; className?: string }) {
  const stage = transferStageLabel(article.storyTransferStage);

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <ConfirmationBadge status={article.confirmationStatus} />
      {stage ? <span className="text-muted-foreground text-xs font-medium">{stage}</span> : null}
      {article.isCorrected ? <CorrectedBadge /> : null}
    </div>
  );
}

function Timestamp({ article }: { article: ArticleSummary }) {
  return (
    <p className="text-muted-foreground font-mono text-[0.7rem] tracking-wide">
      {relativeTime(article.publishedAt)}
    </p>
  );
}

/** The lead story: the one card on the page allowed to be loud. */
export function LeadArticleCard({ article }: { article: ArticleSummary }) {
  return (
    <Card className="group relative overflow-hidden transition-colors hover:border-primary/40">
      {article.leadImageUrl ? (
        <div className="aspect-[2/1] w-full overflow-hidden border-b">
          <ArticleImage article={article} sizes="100vw" priority />
        </div>
      ) : null}

      <div className="p-7 sm:p-10">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/category/${article.primaryCategory}`} className="eyebrow hover:underline">
            {categoryName(article.primaryCategory)}
          </Link>
          <Separator orientation="vertical" className="h-3" />
          <Timestamp article={article} />
        </div>

        <h1 className="mt-4 max-w-3xl text-3xl leading-[1.12] font-semibold sm:text-[2.6rem]">
          <Link href={`/articles/${article.slug}`} className="after:absolute after:inset-0">
            {article.title}
          </Link>
        </h1>

        <p className="text-muted-foreground mt-4 max-w-2xl text-base leading-relaxed">
          {article.summary}
        </p>

        <ArticleMeta article={article} className="mt-6" />
        <ImageCredit article={article} />
      </div>
    </Card>
  );
}

/** The default card used in every grid. */
export function ArticleCard({ article }: { article: ArticleSummary }) {
  return (
    <Card className="group relative h-full overflow-hidden transition-colors hover:border-primary/40">
      {article.leadImageUrl ? (
        <div className="aspect-[16/9] w-full overflow-hidden border-b">
          <ArticleImage article={article} />
        </div>
      ) : null}

      <div className="p-5">
        <div className="flex items-center justify-between gap-3">
          <Link href={`/category/${article.primaryCategory}`} className="eyebrow hover:underline">
            {categoryName(article.primaryCategory)}
          </Link>
          <Timestamp article={article} />
        </div>

        <h3 className="mt-3 text-lg leading-snug font-semibold">
          <Link href={`/articles/${article.slug}`} className="after:absolute after:inset-0">
            {article.title}
          </Link>
        </h3>

        <p className="text-muted-foreground mt-2 line-clamp-3 text-sm leading-relaxed">
          {article.summary}
        </p>

        <ArticleMeta article={article} className="mt-4 pt-4 border-t" />
      </div>
    </Card>
  );
}

/** The sidebar form: a numbered rule-separated list, no card chrome. */
export function ArticleListItem({ article, index }: { article: ArticleSummary; index?: number }) {
  return (
    <li className="group relative border-b py-3.5 last:border-b-0">
      <div className="flex gap-3">
        {index === undefined ? null : (
          <span className="text-muted-foreground mt-0.5 font-mono text-[0.7rem]">
            {String(index).padStart(2, "0")}
          </span>
        )}
        <div className="min-w-0 space-y-1.5">
          <h4 className="text-sm leading-snug font-medium">
            <Link
              href={`/articles/${article.slug}`}
              className="after:absolute after:inset-0 group-hover:text-primary transition-colors"
            >
              {article.title}
            </Link>
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <ConfirmationBadge status={article.confirmationStatus} showIcon={false} />
            <Timestamp article={article} />
          </div>
        </div>
      </div>
    </li>
  );
}

export function ArticleGrid({
  articles,
  emptyMessage = "No published articles yet.",
  columns = 2,
}: {
  articles: ArticleSummary[];
  emptyMessage?: string;
  columns?: 2 | 3;
}) {
  if (articles.length === 0) {
    return <EmptyState>{emptyMessage}</EmptyState>;
  }

  return (
    <div
      className={cn(
        "grid gap-4",
        columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2",
      )}
    >
      {articles.map((article) => (
        <ArticleCard key={article.id} article={article} />
      ))}
    </div>
  );
}

export function ArticleList({
  articles,
  numbered = false,
  emptyMessage,
}: {
  articles: ArticleSummary[];
  numbered?: boolean;
  emptyMessage: string;
}) {
  if (articles.length === 0) {
    return <p className="text-muted-foreground py-3 text-sm">{emptyMessage}</p>;
  }

  return (
    <ul>
      {articles.map((article, position) => (
        <ArticleListItem
          key={article.id}
          article={article}
          index={numbered ? position + 1 : undefined}
        />
      ))}
    </ul>
  );
}
