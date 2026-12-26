import { cn } from "@/lib/utils";
import type { ArticleSummary } from "@/features/public/types";

/**
 * An article's lead image.
 *
 * Deliberately a plain `<img>` rather than `next/image`. Two of the three image origins fight
 * the optimizer: our own badges and category art are SVGs, which `next/image` only serves with
 * `dangerouslyAllowSVG`, and licensed publisher photographs come from whatever hosts an
 * operator has enabled, which cannot be enumerated in `remotePatterns` ahead of time. Turning
 * both of those on to optimize a handful of flat SVGs is a bad trade. These are small, already
 * compressed assets and they are lazy-loaded below the fold.
 */

/** Our own art fills its frame differently from a photograph: a badge is a mark, not a scene. */
function isBadge(url: string): boolean {
  return url.startsWith("/badges/");
}

export function ArticleImage({
  article,
  className,
  sizes = "(min-width: 640px) 50vw, 100vw",
  priority = false,
}: {
  article: Pick<ArticleSummary, "leadImageUrl" | "leadImageCredit" | "title">;
  className?: string;
  sizes?: string;
  priority?: boolean;
}) {
  if (!article.leadImageUrl) {
    return null;
  }

  const badge = isBadge(article.leadImageUrl);

  return (
    <img
      src={article.leadImageUrl}
      // A decorative illustration should not be announced; a photograph of the story should.
      alt={article.leadImageCredit ? article.title : ""}
      aria-hidden={article.leadImageCredit ? undefined : true}
      sizes={sizes}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      // Never leak the reader's path through our site to a third-party image host.
      referrerPolicy="no-referrer"
      className={cn(
        "h-full w-full",
        badge ? "bg-muted object-contain p-6" : "object-cover",
        className,
      )}
    />
  );
}

/**
 * The credit line. Non-null `leadImageCredit` means the picture belongs to a publisher, and
 * showing the credit is a condition of using it — so this renders whenever the credit exists.
 */
export function ImageCredit({
  article,
  className,
}: {
  article: Pick<ArticleSummary, "leadImageCredit" | "leadImageSourceUrl">;
  className?: string;
}) {
  if (!article.leadImageCredit) {
    return null;
  }

  return (
    <p className={cn("text-muted-foreground mt-2 text-xs", className)}>
      {article.leadImageSourceUrl ? (
        <a
          href={article.leadImageSourceUrl}
          rel="noopener noreferrer nofollow"
          target="_blank"
          className="hover:underline"
        >
          {article.leadImageCredit}
        </a>
      ) : (
        article.leadImageCredit
      )}
    </p>
  );
}
