import type { ComponentProps } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  FileText,
  Loader2,
  PauseCircle,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type BadgeVariant = ComponentProps<typeof Badge>["variant"];

/**
 * Every status the console shows is mapped in one place. The console used to colour each
 * table by hand, so the same evidence level could read green on one page and grey on the
 * next; an editor judging whether a claim is safe to publish should never have to wonder
 * whether the colour means the same thing here as it did a page ago.
 */
interface StatusLook {
  variant: BadgeVariant;
  label?: string;
}

/** Evidence strength, shared by stories, reports and individual evidence records. */
const VERIFICATION_LOOKS: Record<string, StatusLook> = {
  official: { variant: "success", label: "official" },
  strong: { variant: "success", label: "strong" },
  moderate: { variant: "warning", label: "moderate" },
  weak: { variant: "secondary", label: "weak" },
  conflicting: { variant: "destructive", label: "conflicting" },
};

/** How firmly a report is allowed to word its claim. */
const CONFIRMATION_LOOKS: Record<string, StatusLook> = {
  officially_confirmed: { variant: "success", label: "officially confirmed" },
  confirmed: { variant: "success", label: "confirmed" },
  reported: { variant: "accent", label: "reported" },
  single_source: { variant: "warning", label: "single source" },
  rumor: { variant: "secondary", label: "rumour" },
  unconfirmed: { variant: "secondary", label: "unconfirmed" },
};

/** Where a report stands editorially. */
const EDITORIAL_LOOKS: Record<string, StatusLook> = {
  DRAFT: { variant: "secondary" },
  VALIDATING: { variant: "secondary" },
  NEEDS_REVIEW: { variant: "warning" },
  APPROVED: { variant: "success" },
  READY_TO_PUBLISH: { variant: "success" },
  PUBLISHING: { variant: "accent" },
  PUBLISHED: { variant: "default" },
  CORRECTED: { variant: "accent" },
  REJECTED: { variant: "destructive" },
  RETRACTED: { variant: "destructive" },
};

/** Pipeline position for news items and stories. */
const PROCESSING_LOOKS: Record<string, StatusLook> = {
  NEW: { variant: "secondary" },
  PENDING: { variant: "secondary" },
  PROCESSING: { variant: "accent" },
  RUNNING: { variant: "accent" },
  NORMALIZED: { variant: "secondary" },
  CLASSIFIED: { variant: "secondary" },
  AWAITING_EVIDENCE: { variant: "warning" },
  NEEDS_REVIEW: { variant: "warning" },
  VERIFIED: { variant: "success" },
  SUCCESS: { variant: "success" },
  COMPLETED: { variant: "success" },
  PARTIAL: { variant: "warning" },
  FAILED: { variant: "destructive" },
  MERGED: { variant: "secondary" },
  ARCHIVED: { variant: "secondary" },
  DUPLICATE: { variant: "warning" },
};

/** Per-source collection health, as the operations endpoint reports it. */
const HEALTH_LOOKS: Record<string, StatusLook> = {
  healthy: { variant: "success" },
  degraded: { variant: "warning" },
  failing: { variant: "destructive" },
  stale: { variant: "warning" },
  inactive: { variant: "secondary" },
};

const ICONS: Record<string, typeof CheckCircle2> = {
  official: ShieldCheck,
  strong: CheckCircle2,
  moderate: AlertTriangle,
  weak: CircleDashed,
  conflicting: XCircle,
  healthy: CheckCircle2,
  degraded: AlertTriangle,
  failing: XCircle,
  stale: AlertTriangle,
  inactive: PauseCircle,
  PUBLISHED: CheckCircle2,
  APPROVED: CheckCircle2,
  READY_TO_PUBLISH: CheckCircle2,
  NEEDS_REVIEW: AlertTriangle,
  REJECTED: XCircle,
  RETRACTED: XCircle,
  FAILED: XCircle,
  SUCCESS: CheckCircle2,
  RUNNING: Loader2,
  PROCESSING: Loader2,
  DRAFT: FileText,
  MERGED: CircleDot,
  ARCHIVED: Archive,
};

const LOOKS_BY_KIND = {
  verification: VERIFICATION_LOOKS,
  confirmation: CONFIRMATION_LOOKS,
  editorial: EDITORIAL_LOOKS,
  processing: PROCESSING_LOOKS,
  health: HEALTH_LOOKS,
} as const;

export type StatusKind = keyof typeof LOOKS_BY_KIND;

/**
 * A status chip. `kind` picks the vocabulary; an unknown value still renders, in the
 * neutral variant, rather than disappearing.
 */
export function StatusBadge({
  kind,
  value,
  withIcon = false,
  className,
}: {
  kind: StatusKind;
  value: string | null | undefined;
  withIcon?: boolean;
  className?: string;
}) {
  if (!value) {
    return <span className="text-muted-foreground text-xs">—</span>;
  }

  const look = LOOKS_BY_KIND[kind][value] ?? { variant: "secondary" as const };
  const Icon = withIcon ? ICONS[value] : undefined;

  return (
    <Badge variant={look.variant} className={className}>
      {Icon ? <Icon aria-hidden /> : null}
      {look.label ?? value.toLowerCase().replaceAll("_", " ")}
    </Badge>
  );
}

/**
 * A machine value shown as-is — a job type, an independence group, an id. Mono, because
 * these are read character by character, not as prose.
 */
export function MonoValue({ className, ...props }: ComponentProps<"span">) {
  return <span className={cn("font-mono text-xs", className)} {...props} />;
}

/** A UTC timestamp. Every stored time is UTC (BR-007), so the console says so once. */
export function Timestamp({ value, className }: { value: string | null; className?: string }) {
  if (!value) {
    return <span className="text-muted-foreground text-xs">—</span>;
  }
  return (
    <time className={cn("text-muted-foreground font-mono text-xs", className)} dateTime={value}>
      {value}
    </time>
  );
}
