import Link from "next/link";
import type { ArticleSummary, Pagination } from "./types";
import { categoryName, confirmationLabel, relativeTime, transferStageLabel } from "./formatting";

export function ConfirmationBadge({ status, size = "sm" }: { status: string; size?: "sm" | "md" }) {
  const { label, tone } = confirmationLabel(status);
  return (
    <span
      className={`inline-flex items-center rounded-full font-semibold tracking-wide uppercase ${tone} ${
        size === "md" ? "px-3 py-1 text-xs" : "px-2 py-0.5 text-[10px]"
      }`}
    >
      {label}
    </span>
  );
}

export function CorrectedBadge() {
  return (
    <span className="inline-flex items-center rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-violet-900 uppercase dark:bg-violet-950 dark:text-violet-200">
      Corrected
    </span>
  );
}

export function ArticleCard({
  article,
  variant = "default",
}: {
  article: ArticleSummary;
  variant?: "default" | "lead" | "compact";
}) {
  const stage = transferStageLabel(article.storyTransferStage);

  if (variant === "compact") {
    return (
      <li className="border-b border-zinc-200 py-3 last:border-b-0 dark:border-zinc-800">
        <Link href={`/articles/${article.slug}`} className="group block">
          <div className="flex flex-wrap items-center gap-2">
            <ConfirmationBadge status={article.confirmationStatus} />
            {article.isCorrected ? <CorrectedBadge /> : null}
          </div>
          <h3 className="mt-1.5 text-sm leading-snug font-semibold group-hover:underline">
            {article.title}
          </h3>
          <p className="mt-1 text-xs text-zinc-500">{relativeTime(article.publishedAt)}</p>
        </Link>
      </li>
    );
  }

  const isLead = variant === "lead";

  return (
    <article
      className={`rounded-xl border border-zinc-200 bg-white p-5 transition hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-600 ${
        isLead ? "sm:p-7" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/category/${article.primaryCategory}`}
          className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          {categoryName(article.primaryCategory)}
        </Link>
        <ConfirmationBadge status={article.confirmationStatus} />
        {stage ? (
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            {stage}
          </span>
        ) : null}
        {article.isCorrected ? <CorrectedBadge /> : null}
      </div>

      <h2
        className={`mt-2 font-semibold tracking-tight ${isLead ? "text-2xl sm:text-3xl" : "text-lg"}`}
      >
        <Link href={`/articles/${article.slug}`} className="hover:underline">
          {article.title}
        </Link>
      </h2>

      <p className={`mt-2 text-zinc-600 dark:text-zinc-400 ${isLead ? "text-base" : "text-sm"}`}>
        {article.summary}
      </p>

      <p className="mt-3 text-xs text-zinc-500">
        {relativeTime(article.publishedAt)}
        <span className="mx-1.5">·</span>
        AI-assisted
      </p>
    </article>
  );
}

export function ArticleGrid({
  articles,
  emptyMessage = "No published articles yet.",
}: {
  articles: ArticleSummary[];
  emptyMessage?: string;
}) {
  if (articles.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
        {emptyMessage}
      </p>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {articles.map((article) => (
        <ArticleCard key={article.id} article={article} />
      ))}
    </div>
  );
}

export function SectionHeading({
  title,
  href,
  linkLabel = "See all",
}: {
  title: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="flex items-baseline justify-between border-b border-zinc-200 pb-2 dark:border-zinc-800">
      <h2 className="text-sm font-semibold tracking-wider text-zinc-500 uppercase">{title}</h2>
      {href ? (
        <Link
          href={href}
          className="text-xs font-medium text-zinc-600 hover:underline dark:text-zinc-400"
        >
          {linkLabel}
        </Link>
      ) : null}
    </div>
  );
}

export function PaginationControls({
  pagination,
  basePath,
  extraParams = {},
}: {
  pagination: Pagination;
  basePath: string;
  extraParams?: Record<string, string | undefined>;
}) {
  const totalPages = Math.max(1, Math.ceil(pagination.total / pagination.pageSize));
  if (totalPages <= 1) {
    return null;
  }

  const buildHref = (page: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(extraParams)) {
      if (value) {
        search.set(key, value);
      }
    }
    if (page > 1) {
      search.set("page", String(page));
    }
    const serialized = search.toString();
    return serialized ? `${basePath}?${serialized}` : basePath;
  };

  const linkClass =
    "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800";

  return (
    <nav className="flex items-center justify-between pt-2" aria-label="Pagination">
      {pagination.page > 1 ? (
        <Link href={buildHref(pagination.page - 1)} className={linkClass} rel="prev">
          ← Newer
        </Link>
      ) : (
        <span />
      )}
      <span className="text-xs text-zinc-500">
        Page {pagination.page} of {totalPages}
      </span>
      {pagination.page < totalPages ? (
        <Link href={buildHref(pagination.page + 1)} className={linkClass} rel="next">
          Older →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
