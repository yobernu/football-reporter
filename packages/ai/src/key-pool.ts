import { createHash } from "node:crypto";

/**
 * A rotating pool of provider API keys that knows which of them still has quota.
 *
 * Why this exists: the free Gemini tier caps requests per minute *and* per day. A single key
 * runs the newsroom for a few hours and then answers every call with 429 for the rest of the
 * day, which looks from the outside exactly like a quiet news day. Holding several keys and
 * rotating between them multiplies the daily allowance — but only if the pool remembers which
 * keys are spent, because a key that has hit its daily cap will keep returning 429 until the
 * quota resets, and retrying it just burns latency on every call.
 *
 * So the pool tracks state per key rather than merely cycling:
 *
 * - **available** — may be handed out.
 * - **cooling** — tripped a per-minute limit; usable again in seconds.
 * - **exhausted** — tripped a per-day limit; usable again at the provider's daily reset.
 * - **disabled** — rejected as invalid or revoked. Never retried; only a redeploy clears it.
 *
 * Two deliberate properties:
 *
 * 1. **Keys are never logged, stored, or returned in a snapshot.** Everything outward-facing
 *    carries a label and a four-character fingerprint, which is enough for an operator to tell
 *    which key is in trouble and useless to anyone reading the logs (NFR-SEC-008).
 * 2. **Cooldowns are wall-clock deadlines, not timers.** A deadline survives a process restart
 *    once persisted, which matters on a host that recycles the worker: an in-memory timer would
 *    reset on every boot and send the next call straight back into a spent key.
 */

/** Per-minute limits clear quickly; this is the fallback when the provider names no delay. */
const DEFAULT_MINUTE_COOLDOWN_MS = 60_000;

/** Ceiling on a provider-supplied retry delay, so a malformed header cannot park a key for days. */
const MAX_COOLDOWN_MS = 24 * 60 * 60 * 1_000;

/**
 * Google resets per-day quota at midnight Pacific, not on a rolling 24-hour window and not at
 * UTC midnight. Waiting out a rolling day would idle a key for hours longer than necessary.
 */
export const GEMINI_QUOTA_RESET_TIME_ZONE = "America/Los_Angeles";

export type ApiKeyStatus = "available" | "cooling" | "exhausted" | "disabled";

/** Which limit a 429 was about. Per-day waits for the provider's reset; per-minute waits seconds. */
export type QuotaScope = "minute" | "day" | "unknown";

export interface ApiKeyState {
  /** Stable identity derived from the key itself, so state survives reordering of the key list. */
  keyHash: string;
  /** Operator-facing name, e.g. `gemini-2`. Positional, and only ever used for display. */
  label: string;
  /** Last four characters of the key. Enough to identify it in a console; not enough to use it. */
  fingerprint: string;
  status: ApiKeyStatus;
  /** When a cooling or exhausted key may be tried again. Null for available and disabled keys. */
  cooldownUntil: Date | null;
  /** Why it is not available, in words an operator can act on. Never contains the key. */
  reason: string | null;
  successCount: number;
  failureCount: number;
  lastUsedAt: Date | null;
  lastErrorAt: Date | null;
}

/** A key handed out for one call, with the label needed to report back how it went. */
export interface LeasedApiKey {
  keyHash: string;
  label: string;
  fingerprint: string;
  secret: string;
}

/** Persistence for key state. Optional: without one the pool still works, it just forgets. */
export interface ApiKeyStateStore {
  load(provider: string): Promise<ApiKeyState[]>;
  save(provider: string, state: ApiKeyState): Promise<void>;
}

export interface ApiKeyPoolOptions {
  /** Provider these keys belong to, e.g. `gemini`. Namespaces the persisted state. */
  provider: string;
  keys: readonly string[];
  store?: ApiKeyStateStore | null;
  /** Time zone whose midnight ends a per-day quota. */
  quotaResetTimeZone?: string;
  /** Called on every state transition, for structured logging. Never receives a key. */
  onStateChange?: (state: ApiKeyState, previous: ApiKeyStatus) => void;
}

/** Wall-clock offset of a time zone from UTC at a given instant, in milliseconds. */
function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);

  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  // `hour12: false` renders midnight as 24 in some ICU versions; normalise it back to 0.
  const asIfUtc = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour") % 24,
    read("minute"),
    read("second"),
  );
  return asIfUtc - instant.getTime();
}

/**
 * The next midnight in `timeZone`, as a UTC instant.
 *
 * The offset is resolved twice because it can change between now and the target — on a DST
 * boundary the first guess lands an hour out, which would wake a key up before its quota resets.
 */
export function nextMidnightIn(timeZone: string, now: Date): Date {
  const offset = timeZoneOffsetMs(now, timeZone);
  const local = new Date(now.getTime() + offset);
  const nextLocalMidnight = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate() + 1,
  );

  const firstGuess = nextLocalMidnight - offset;
  const settledOffset = timeZoneOffsetMs(new Date(firstGuess), timeZone);
  return new Date(nextLocalMidnight - settledOffset);
}

/** Non-reversible, stable identity for a key, so persisted state never holds the secret. */
export function hashApiKey(secret: string): string {
  return createHash("sha256").update(secret).digest("hex").slice(0, 32);
}

function fingerprintOf(secret: string): string {
  return secret.length <= 4 ? "****" : `…${secret.slice(-4)}`;
}

/**
 * Splits an operator-supplied key list. Accepts commas, whitespace and newlines so a value
 * pasted from a dashboard works whichever way it was copied, and drops blanks and duplicates:
 * the same key twice is one key's quota, and counting it twice would overstate the pool.
 */
export function parseApiKeyList(...values: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    for (const candidate of (value ?? "").split(/[,\s]+/)) {
      const key = candidate.trim();
      if (key.length > 0) {
        seen.add(key);
      }
    }
  }
  return [...seen];
}

export class ApiKeyPool {
  readonly provider: string;
  private readonly secrets = new Map<string, string>();
  private readonly states = new Map<string, ApiKeyState>();
  private readonly order: string[] = [];
  private readonly store: ApiKeyStateStore | null;
  private readonly quotaResetTimeZone: string;
  private readonly onStateChange: ((state: ApiKeyState, previous: ApiKeyStatus) => void) | null;
  /** Round-robin cursor. Spreads load so no single key absorbs the per-minute limit alone. */
  private cursor = 0;

  constructor(options: ApiKeyPoolOptions) {
    this.provider = options.provider;
    this.store = options.store ?? null;
    this.quotaResetTimeZone = options.quotaResetTimeZone ?? GEMINI_QUOTA_RESET_TIME_ZONE;
    this.onStateChange = options.onStateChange ?? null;

    options.keys.forEach((secret, index) => {
      const keyHash = hashApiKey(secret);
      if (this.states.has(keyHash)) {
        return;
      }
      this.secrets.set(keyHash, secret);
      this.order.push(keyHash);
      this.states.set(keyHash, {
        keyHash,
        label: `${options.provider}-${index + 1}`,
        fingerprint: fingerprintOf(secret),
        status: "available",
        cooldownUntil: null,
        reason: null,
        successCount: 0,
        failureCount: 0,
        lastUsedAt: null,
        lastErrorAt: null,
      });
    });
  }

  get size(): number {
    return this.order.length;
  }

  /** Hashes of the keys this pool holds, for reconciling persisted state against the config. */
  get keyHashes(): readonly string[] {
    return [...this.order];
  }

  /**
   * Restores persisted state for keys this pool holds.
   *
   * Rows for keys that are no longer configured are ignored rather than resurrected — an
   * operator who removed a key meant it. Counters and deadlines are taken from the store;
   * labels are not, because they are positional and this process's ordering is authoritative.
   */
  hydrate(records: readonly ApiKeyState[], now = new Date()): void {
    for (const record of records) {
      const current = this.states.get(record.keyHash);
      if (!current) {
        continue;
      }
      this.states.set(record.keyHash, {
        ...current,
        status: record.status,
        cooldownUntil: record.cooldownUntil,
        reason: record.reason,
        successCount: record.successCount,
        failureCount: record.failureCount,
        lastUsedAt: record.lastUsedAt,
        lastErrorAt: record.lastErrorAt,
      });
      this.refresh(record.keyHash, now);
    }
  }

  /** Clears a cooldown whose deadline has passed. Called before any read of a key's status. */
  private refresh(keyHash: string, now: Date): void {
    const state = this.states.get(keyHash);
    if (!state || (state.status !== "cooling" && state.status !== "exhausted")) {
      return;
    }
    if (state.cooldownUntil && state.cooldownUntil.getTime() > now.getTime()) {
      return;
    }
    this.transition(state, "available", { cooldownUntil: null, reason: null });
  }

  private transition(
    state: ApiKeyState,
    status: ApiKeyStatus,
    patch: Partial<ApiKeyState> = {},
  ): void {
    const previous = state.status;
    const next: ApiKeyState = { ...state, ...patch, status };
    this.states.set(state.keyHash, next);

    // Two concurrent calls can both lease a key and both report the same rejection. The second
    // report changes nothing, so it is not announced: an operator reading the log should see one
    // line per real transition, not one per in-flight request.
    const movedDeadline =
      (patch.cooldownUntil ?? null)?.getTime() !== (state.cooldownUntil ?? null)?.getTime();
    if (previous !== status || movedDeadline) {
      this.onStateChange?.(next, previous);
    }
    // Persistence is best-effort and off the hot path: losing a write costs one wasted call
    // after the next restart, while awaiting it would put a database round trip in front of
    // every AI request.
    void this.store?.save(this.provider, next).catch(() => {});
  }

  /** True when at least one key could be used right now. */
  hasAvailableKey(now = new Date()): boolean {
    return this.availableCount(now) > 0;
  }

  availableCount(now = new Date()): number {
    let count = 0;
    for (const keyHash of this.order) {
      this.refresh(keyHash, now);
      if (this.states.get(keyHash)?.status === "available") {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Hands out the next usable key, or null when every key is spent.
   *
   * Round-robin rather than "first available": the per-minute limit is per key, so always
   * starting at the head would drive key one into a 429 while the others sat idle.
   *
   * `excluded` holds keys already tried within the current request, so a single call that
   * rotates past a 429 never comes back round to the key that just rejected it.
   */
  acquire(now = new Date(), excluded: ReadonlySet<string> = new Set()): LeasedApiKey | null {
    for (let attempt = 0; attempt < this.order.length; attempt += 1) {
      const keyHash = this.order[(this.cursor + attempt) % this.order.length];
      if (!keyHash || excluded.has(keyHash)) {
        continue;
      }
      this.refresh(keyHash, now);
      const state = this.states.get(keyHash);
      const secret = this.secrets.get(keyHash);
      if (!state || !secret || state.status !== "available") {
        continue;
      }

      this.cursor = (this.cursor + attempt + 1) % this.order.length;
      this.states.set(keyHash, { ...state, lastUsedAt: now });
      return { keyHash, label: state.label, fingerprint: state.fingerprint, secret };
    }
    return null;
  }

  reportSuccess(keyHash: string, now = new Date()): void {
    const state = this.states.get(keyHash);
    if (!state) {
      return;
    }
    this.transition(state, "available", {
      successCount: state.successCount + 1,
      cooldownUntil: null,
      reason: null,
      lastUsedAt: now,
    });
  }

  /**
   * Records a 429 and parks the key until its quota can plausibly have reset.
   *
   * A per-day violation waits for the provider's daily reset; anything else waits out the
   * provider's stated delay, or a minute. Parking a daily-capped key for sixty seconds would
   * have it fail again sixty seconds later, forever.
   */
  reportRateLimited(
    keyHash: string,
    limit: { scope: QuotaScope; retryAfterMs?: number | undefined; message?: string },
    now = new Date(),
  ): void {
    const state = this.states.get(keyHash);
    if (!state) {
      return;
    }

    const exhausted = limit.scope === "day";
    const cooldownUntil = exhausted
      ? nextMidnightIn(this.quotaResetTimeZone, now)
      : new Date(
          now.getTime() +
            Math.min(limit.retryAfterMs ?? DEFAULT_MINUTE_COOLDOWN_MS, MAX_COOLDOWN_MS),
        );

    this.transition(state, exhausted ? "exhausted" : "cooling", {
      cooldownUntil,
      reason:
        limit.message ??
        (exhausted ? "Daily request quota exhausted" : "Per-minute rate limit reached"),
      failureCount: state.failureCount + 1,
      lastErrorAt: now,
    });
  }

  /** A key the provider rejected outright. Retrying it is pointless until someone fixes it. */
  reportInvalid(keyHash: string, message: string, now = new Date()): void {
    const state = this.states.get(keyHash);
    if (!state) {
      return;
    }
    this.transition(state, "disabled", {
      cooldownUntil: null,
      reason: message,
      failureCount: state.failureCount + 1,
      lastErrorAt: now,
    });
  }

  /**
   * A failure that says nothing about quota — a timeout, a 500, a dropped socket. The key stays
   * available: taking it out of rotation for the provider's own outage would shrink the pool
   * exactly when the other keys are failing too.
   */
  reportTransientFailure(keyHash: string, message: string, now = new Date()): void {
    const state = this.states.get(keyHash);
    if (!state) {
      return;
    }
    const next: ApiKeyState = {
      ...state,
      failureCount: state.failureCount + 1,
      lastErrorAt: now,
      reason: message,
    };
    this.states.set(keyHash, next);
    void this.store?.save(this.provider, next).catch(() => {});
  }

  /** The earliest moment any key becomes usable again, or null if one already is (or none can). */
  nextAvailableAt(now = new Date()): Date | null {
    if (this.hasAvailableKey(now)) {
      return null;
    }
    const deadlines = [...this.states.values()]
      .map((state) => state.cooldownUntil)
      .filter((deadline): deadline is Date => deadline !== null);
    if (deadlines.length === 0) {
      return null;
    }
    return new Date(Math.min(...deadlines.map((deadline) => deadline.getTime())));
  }

  /** Operator-facing view. Contains no secrets and is safe to serve to the admin console. */
  snapshot(now = new Date()): ApiKeyState[] {
    for (const keyHash of this.order) {
      this.refresh(keyHash, now);
    }
    return this.order
      .map((keyHash) => this.states.get(keyHash))
      .filter((state): state is ApiKeyState => state !== undefined)
      .map((state) => ({ ...state }));
  }
}
