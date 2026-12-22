import { EDITORIAL_CATEGORIES } from "@football-reporter/core";

const CATEGORY_NAMES = new Map<string, string>(
  EDITORIAL_CATEGORIES.map((category) => [category.slug, category.name]),
);

export function categoryName(slug: string): string {
  return CATEGORY_NAMES.get(slug) ?? slug.replaceAll("-", " ");
}

/**
 * Reader-facing wording for a report's confirmation status.
 * Nothing below `confirmed` may ever read as settled fact (BR-002), so the labels
 * stay explicit about attribution.
 */
const CONFIRMATION_LABELS: Record<string, { label: string; tone: string; note: string }> = {
  official: {
    label: "Officially confirmed",
    tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
    note: "Confirmed by an official club or governing-body announcement.",
  },
  confirmed: {
    label: "Confirmed",
    tone: "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200",
    note: "Confirmed by multiple independent reliable sources.",
  },
  reported: {
    label: "Reported",
    tone: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
    note: "Reported by independent outlets but not officially announced.",
  },
  attributed_report: {
    label: "Single-source report",
    tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
    note: "Attributed to the reporting outlet below and not independently confirmed.",
  },
  rumor: {
    label: "Unconfirmed rumour",
    tone: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
    note: "Unconfirmed. Treat this as speculation until a club or reliable outlet confirms it.",
  },
  disputed: {
    label: "Disputed",
    tone: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
    note: "Sources conflict on this story. The reporting below disagrees.",
  },
};

export function confirmationLabel(status: string) {
  return (
    CONFIRMATION_LABELS[status] ?? {
      label: status.replaceAll("_", " "),
      tone: "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200",
      note: "Confirmation level not established.",
    }
  );
}

const TRANSFER_STAGE_LABELS: Record<string, string> = {
  rumor: "Rumour",
  club_interest: "Club interest",
  negotiations: "In negotiations",
  agreement: "Agreement reported",
  medical: "Medical stage",
  official: "Officially announced",
  completed: "Completed",
};

export function transferStageLabel(stage: string | null): string | null {
  return stage ? (TRANSFER_STAGE_LABELS[stage] ?? stage.replaceAll("_", " ")) : null;
}

/** All public timestamps are rendered from UTC (BR-007). */
export function formatPublishedAt(value: string | null): string {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

export function relativeTime(value: string | null): string {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  return `${Math.round(hours / 24)}d ago`;
}

/** Report bodies are stored as plain text with blank-line paragraph breaks. */
export function toParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}
