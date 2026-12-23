import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { Eyebrow } from "@/components/news/primitives";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * The console's page masthead: the same mono eyebrow and serif accent the public site
 * uses, so the two halves of the product read as one.
 */
export function PageHeader({
  eyebrow,
  title,
  accent,
  description,
  backHref,
  backLabel,
  actions,
  children,
}: {
  eyebrow: string;
  title: string;
  accent?: string;
  description?: ReactNode;
  backHref?: string;
  backLabel?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="space-y-3 pb-7">
      {backHref ? (
        <Link
          href={backHref}
          className="text-muted-foreground hover:text-foreground group inline-flex items-center gap-1.5 text-sm transition-colors"
        >
          <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" />
          {backLabel ?? "Back"}
        </Link>
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Eyebrow>{eyebrow}</Eyebrow>
          <h1 className="text-2xl font-semibold text-balance sm:text-[1.75rem]">
            {title}
            {accent ? <span className="serif-accent text-primary"> {accent}</span> : null}
          </h1>
          {description ? (
            <p className="text-muted-foreground max-w-2xl text-sm">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      {children}
    </header>
  );
}

/** A titled block within a page. The eyebrow carries the title, as on the public site. */
export function Panel({
  title,
  description,
  actions,
  tone = "default",
  className,
  children,
  ...props
}: Omit<ComponentProps<"section">, "title"> & {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  tone?: "default" | "warning" | "danger";
}) {
  const tones = {
    default: "",
    warning: "border-warning/40 bg-warning/5",
    danger: "border-destructive/40 bg-destructive/5",
  } as const;

  return (
    <section
      className={cn(
        "bg-card text-card-foreground rounded-[var(--radius-card)] border p-5",
        tones[tone],
        className,
      )}
      {...props}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <Eyebrow>{title}</Eyebrow>
          {description ? (
            <p className="text-muted-foreground max-w-2xl text-sm">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** A labelled form control with optional helper text. */
export function Field({
  label,
  hint,
  htmlFor,
  className,
  children,
}: {
  label: string;
  hint?: ReactNode;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-muted-foreground text-xs">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}

/**
 * A result message for an action the editor just took. Kept as one component so a failed
 * publish never renders as quietly as a successful one.
 */
export function Callout({
  tone,
  children,
  className,
}: {
  tone: "info" | "success" | "warning" | "danger";
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    info: "border-border bg-muted text-foreground",
    success: "border-success/30 bg-success/8 text-success",
    warning: "border-warning/35 bg-warning/8 text-warning",
    danger: "border-destructive/30 bg-destructive/8 text-destructive",
  } as const;

  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-[var(--radius-compact)] border px-3.5 py-2.5 text-sm",
        tones[tone],
        className,
      )}
    >
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Renders whichever of an error/notice pair is set, so pages stop hand-rolling both. */
export function ActionResult({ error, notice }: { error?: string | null; notice?: string | null }) {
  if (error) {
    return <Callout tone="danger">{error}</Callout>;
  }
  if (notice) {
    return <Callout tone="success">{notice}</Callout>;
  }
  return null;
}

/** A label/value pair, used in the verification and publishing summaries. */
export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

/** A row of filters above a table. */
export function Toolbar({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-center gap-x-5 gap-y-3", className)} {...props} />
  );
}

export function LoadingState({ children }: { children: ReactNode }) {
  return (
    <div className="text-muted-foreground flex items-center gap-2 py-10 text-sm">{children}</div>
  );
}
