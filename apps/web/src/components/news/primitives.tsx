import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** The reference's mono micro-label. Numbered when an index is given. */
export function Eyebrow({
  children,
  index,
  muted = false,
  className,
  ...props
}: ComponentProps<"p"> & { index?: number; muted?: boolean }) {
  return (
    <p className={cn("eyebrow", muted && "eyebrow-muted", className)} {...props}>
      {index === undefined ? null : (
        <span className="text-muted-foreground mr-2">{String(index).padStart(2, "0")}</span>
      )}
      {children}
    </p>
  );
}

/** Page width. The reference uses a small set of fixed measures rather than a fluid one. */
export function Container({
  className,
  width = "wide",
  ...props
}: ComponentProps<"div"> & { width?: "prose" | "narrow" | "wide" | "full" }) {
  const widths = {
    prose: "max-w-[48rem]",
    narrow: "max-w-[64rem]",
    wide: "max-w-[80rem]",
    full: "max-w-[96rem]",
  } as const;

  return <div className={cn("mx-auto w-full px-5 sm:px-8", widths[width], className)} {...props} />;
}

export function Section({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("section-rhythm", className)} {...props} />;
}

/**
 * A section header: numbered eyebrow, a title whose last phrase may be set in the serif
 * accent, and an optional link out to the full listing.
 */
export function SectionHeader({
  eyebrow,
  index,
  title,
  accent,
  description,
  href,
  linkLabel = "See all",
  className,
}: {
  eyebrow: string;
  index?: number;
  title: string;
  accent?: string;
  description?: string;
  href?: string;
  linkLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("mb-7 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="space-y-2">
        <Eyebrow index={index}>{eyebrow}</Eyebrow>
        <h2 className="text-2xl font-semibold sm:text-[1.75rem]">
          {title}
          {accent ? <span className="serif-accent text-primary"> {accent}</span> : null}
        </h2>
        {description ? (
          <p className="text-muted-foreground max-w-xl text-sm">{description}</p>
        ) : null}
      </div>

      {href ? (
        <Link
          href={href}
          className="text-muted-foreground hover:text-foreground group inline-flex items-center gap-1.5 text-sm font-medium transition-colors"
        >
          {linkLabel}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : null}
    </div>
  );
}

/** A quiet placeholder that keeps an empty section from collapsing. */
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="border-border text-muted-foreground rounded-[var(--radius-card)] border border-dashed px-6 py-12 text-center text-sm">
      {children}
    </div>
  );
}
