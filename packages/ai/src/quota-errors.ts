import type { QuotaScope } from "./key-pool";

/**
 * Reads a provider's rejection and works out what it means for the key that made the call.
 *
 * The distinction that matters is between "you are going too fast" and "you are out for the
 * day". Both arrive as HTTP 429, and treating them alike is wrong in both directions: backing
 * off sixty seconds from a spent daily quota fails again a minute later and every minute after
 * that, while parking a key until tomorrow because it briefly exceeded a per-minute limit
 * throws away most of the day's allowance.
 *
 * Google distinguishes them in the error body, inside `error.details`:
 *
 * ```json
 * { "error": { "code": 429, "status": "RESOURCE_EXHAUSTED", "details": [
 *     { "@type": "type.googleapis.com/google.rpc.QuotaFailure",
 *       "violations": [{ "quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] },
 *     { "@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "33s" } ] } }
 * ```
 *
 * A `quotaId` containing `PerDay` is the daily cap; `PerMinute` is the short one. When the body
 * carries neither — a shape change, a proxy's own 429, a provider that words it differently —
 * the scope is `unknown` and the caller backs off briefly rather than guessing "exhausted",
 * because a wrong "exhausted" silences a key for the rest of the day.
 */

export interface QuotaFailureDetail {
  "@type"?: string;
  violations?: Array<{ quotaId?: string; quotaMetric?: string; quotaValue?: string }>;
  retryDelay?: string;
}

export interface ProviderErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: QuotaFailureDetail[];
  };
}

export interface QuotaVerdict {
  scope: QuotaScope;
  retryAfterMs?: number | undefined;
  /** Operator-facing explanation. Derived from the provider's own words; carries no key. */
  message: string;
}

/** Parses a google.rpc.RetryInfo duration (`"33s"`, `"1.5s"`) into milliseconds. */
export function parseRetryDelay(raw: string | undefined): number | undefined {
  if (!raw) {
    return undefined;
  }
  const match = /^([0-9]+(?:\.[0-9]+)?)s$/.exec(raw.trim());
  if (!match?.[1]) {
    return undefined;
  }
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1_000) : undefined;
}

/** Reads a `Retry-After` header, which may be seconds or an HTTP date. */
export function parseRetryAfterHeader(
  raw: string | null | undefined,
  now = new Date(),
): number | undefined {
  if (!raw) {
    return undefined;
  }
  const seconds = Number(raw.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1_000);
  }
  const at = Date.parse(raw);
  if (Number.isNaN(at)) {
    return undefined;
  }
  return Math.max(0, at - now.getTime());
}

export function classifyQuotaError(
  body: ProviderErrorBody | undefined,
  headers?: Headers | null,
  now = new Date(),
): QuotaVerdict {
  const details = body?.error?.details ?? [];
  const quotaIds = details.flatMap(
    (detail) =>
      detail.violations?.map((violation) => violation.quotaId ?? violation.quotaMetric ?? "") ?? [],
  );

  const retryAfterMs =
    details.map((detail) => parseRetryDelay(detail.retryDelay)).find((ms) => ms !== undefined) ??
    parseRetryAfterHeader(headers?.get("retry-after"), now);

  const providerMessage = body?.error?.message?.trim();

  if (quotaIds.some((id) => /per ?day/i.test(id))) {
    return {
      scope: "day",
      retryAfterMs,
      message: `Daily quota exhausted (${quotaIds.find((id) => /per ?day/i.test(id)) ?? "per-day quota"})`,
    };
  }

  if (quotaIds.some((id) => /per ?minute/i.test(id))) {
    return {
      scope: "minute",
      retryAfterMs,
      message: "Per-minute rate limit reached",
    };
  }

  // Some per-day rejections name the limit only in prose. Matched narrowly so an ordinary
  // "rate limit exceeded" is never mistaken for a day-long outage.
  if (providerMessage && /quota.*(per day|daily)|daily.*(quota|limit)/i.test(providerMessage)) {
    return { scope: "day", retryAfterMs, message: "Daily quota exhausted" };
  }

  return {
    scope: "unknown",
    retryAfterMs,
    message: providerMessage ? `Rate limited: ${providerMessage.slice(0, 200)}` : "Rate limited",
  };
}

/**
 * True when the provider says the key itself is unusable — wrong, revoked, or not entitled to
 * the API. Distinguished from a quota rejection because no amount of waiting fixes it.
 */
export function isKeyRejection(status: number, body: ProviderErrorBody | undefined): boolean {
  if (status !== 400 && status !== 401 && status !== 403) {
    return false;
  }
  const message = `${body?.error?.status ?? ""} ${body?.error?.message ?? ""}`;
  return /API_KEY_INVALID|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED|expired|revoked|has not been used|is disabled/i.test(
    message,
  );
}
