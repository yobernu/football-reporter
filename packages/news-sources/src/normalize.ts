import { createHash } from "node:crypto";
import { ValidationError, clampExcerpt, utcNow } from "@football-reporter/core";
import { sanitizeFeedText } from "./sanitize";
import type { NormalizedNewsItem, RawFetchedItem } from "./types";

const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "source",
]);

const PRIVATE_IP_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^fc00:/i,
  /^fe80:/i,
];

/** Validates that a source URL uses http/https and is not targeting internal network addresses. */
export function assertSafeSourceUrl(
  rawUrl: string,
  options: { allowLocalhost?: boolean } = {},
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError(`Invalid source URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ValidationError(`Unsupported source URL protocol: "${parsed.protocol}"`);
  }

  if (!options.allowLocalhost) {
    const host = parsed.hostname.toLowerCase();
    if (PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(host))) {
      throw new ValidationError(`Blocked private or loopback source host: "${host}"`);
    }
  }

  return parsed;
}

/** Strips tracking query params and normalizes scheme, host, and trailing slashes. */
export function canonicalizeUrl(rawUrl: string): string {
  const url = new URL(rawUrl.trim());
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";

  for (const key of Array.from(url.searchParams.keys())) {
    if (key.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();

  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.slice(0, -1);
  }
  return url.toString();
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeTextForHash(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function computeContentHash(title: string, excerpt: string, canonicalUrl: string): string {
  return sha256Hex(`${title.trim()}|${excerpt.trim()}|${canonicalUrl}`);
}

export function computeNormalizedContentHash(title: string, excerpt: string): string {
  const normTitle = normalizeTextForHash(title);
  const normExcerpt = normalizeTextForHash(excerpt).slice(0, 200);
  return sha256Hex(`${normTitle}|${normExcerpt}`);
}

/** Normalizes a raw fetched item into a copyright-safe internal item with UTC timestamps. */
export function normalizeFetchedItem(
  sourceId: string,
  raw: RawFetchedItem,
  collectedAt = utcNow(),
): NormalizedNewsItem {
  const canonicalUrl = canonicalizeUrl(raw.originalUrl);

  // Feed values are untrusted: strip markup before anything is stored, shown, or prompted with.
  const safeTitle = sanitizeFeedText(raw.title);
  const safeDescription = sanitizeFeedText(raw.description);
  const safeAuthor = sanitizeFeedText(raw.author);

  const originalTitle = clampExcerpt(safeTitle, 300);
  const permittedExcerpt = clampExcerpt(safeDescription || safeTitle, 500);
  const contentHash = computeContentHash(originalTitle, permittedExcerpt, canonicalUrl);
  const normalizedContentHash = computeNormalizedContentHash(originalTitle, permittedExcerpt);

  return {
    sourceId,
    externalId: raw.externalId ? raw.externalId.trim() : null,
    originalUrl: raw.originalUrl.trim(),
    canonicalUrl,
    originalTitle,
    description: safeDescription ? clampExcerpt(safeDescription, 500) : null,
    permittedExcerpt,
    author: safeAuthor ? clampExcerpt(safeAuthor, 150) : null,
    leadImageUrl: raw.leadImageUrl,
    publishedAt: raw.publishedAt,
    collectedAt,
    contentHash,
    normalizedContentHash,
    sourceMetadata: raw.metadata,
  };
}
