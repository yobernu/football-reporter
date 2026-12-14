/** Returns the current UTC Date instance. */
export function utcNow(): Date {
  return new Date();
}

/** Returns the current UTC timestamp in ISO-8601 format. */
export function utcNowIso(): string {
  return new Date().toISOString();
}

/** Parses an arbitrary date input into a valid UTC Date, or null when invalid. */
export function toUtcDate(value: string | Date | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Converts arbitrary text into a URL-safe lowercase slug. */
export function toSlug(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Normalizes a team or entity alias for deterministic matching. */
export function normalizeAlias(alias: string): string {
  return alias
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strips HTML tags, collapses whitespace, and caps permitted source excerpts. */
export function clampExcerpt(raw: string | null | undefined, maxLength = 500): string {
  if (!raw) {
    return "";
  }
  const clean = raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= maxLength) {
    return clean;
  }
  return `${clean.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}
