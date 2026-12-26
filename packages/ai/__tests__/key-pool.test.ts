import { describe, expect, it, vi } from "vitest";
import {
  AIQuotaExhaustedError,
  ApiKeyPool,
  GeminiProvider,
  classifyQuotaError,
  createAIProviders,
  isKeyRejection,
  nextMidnightIn,
  parseApiKeyList,
  parseRetryDelay,
  type AICompletionRequest,
  type ApiKeyState,
  type ApiKeyStateStore,
} from "../src";

const REQUEST: AICompletionRequest = {
  task: "classification",
  promptVersion: "v1",
  systemPrompt: "system",
  userPrompt: "user",
};

function quotaBody(quotaId: string, retryDelay = "33s") {
  return {
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      message: "You exceeded your current quota.",
      details: [
        {
          "@type": "type.googleapis.com/google.rpc.QuotaFailure",
          violations: [{ quotaId }],
        },
        { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay },
      ],
    },
  };
}

function okBody(text = '{"ok":true}') {
  return {
    candidates: [{ content: { parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
  };
}

/**
 * A fresh Response per call. A `Response` body may be read only once, so a mock that resolves
 * the same object twice fails on the second read for reasons that have nothing to do with the
 * behaviour under test.
 */
function jsonResponse(status: number, body: unknown): () => Response {
  return () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
}

describe("key list parsing", () => {
  it("accepts commas, whitespace and newlines, and drops blanks", () => {
    expect(parseApiKeyList("a, b\nc  d,,")).toEqual(["a", "b", "c", "d"]);
  });

  it("counts a repeated key once, because it is one quota", () => {
    expect(parseApiKeyList("a,b", "a")).toEqual(["a", "b"]);
  });

  it("returns nothing when no key is set", () => {
    expect(parseApiKeyList(undefined, "")).toEqual([]);
  });
});

describe("quota error classification", () => {
  it("reads a per-day violation as a spent daily quota", () => {
    const verdict = classifyQuotaError(
      quotaBody("GenerateRequestsPerDayPerProjectPerModel-FreeTier"),
    );
    expect(verdict.scope).toBe("day");
    expect(verdict.retryAfterMs).toBe(33_000);
  });

  it("reads a per-minute violation as a short rate limit", () => {
    expect(classifyQuotaError(quotaBody("GenerateRequestsPerMinutePerProjectPerModel")).scope).toBe(
      "minute",
    );
  });

  it("falls back to unknown rather than guessing a day-long outage", () => {
    expect(classifyQuotaError({ error: { message: "Too many requests" } }).scope).toBe("unknown");
  });

  it("reads Retry-After when the body carries no RetryInfo", () => {
    const verdict = classifyQuotaError(
      { error: { message: "slow down" } },
      new Headers({
        "retry-after": "12",
      }),
    );
    expect(verdict.retryAfterMs).toBe(12_000);
  });

  it("parses fractional retry delays and rejects malformed ones", () => {
    expect(parseRetryDelay("1.5s")).toBe(1_500);
    expect(parseRetryDelay("soon")).toBeUndefined();
  });

  it("recognises a rejected key but not an ordinary bad request", () => {
    expect(
      isKeyRejection(400, { error: { status: "INVALID_ARGUMENT", message: "API_KEY_INVALID" } }),
    ).toBe(true);
    expect(isKeyRejection(400, { error: { message: "maxOutputTokens must be positive" } })).toBe(
      false,
    );
    expect(isKeyRejection(500, { error: { message: "API_KEY_INVALID" } })).toBe(false);
  });
});

describe("daily quota reset", () => {
  it("waits for the next Pacific midnight, not a rolling day", () => {
    // 2026-06-15T20:00Z is 13:00 in Los Angeles (PDT, UTC-7), so the reset is 11 hours away.
    const reset = nextMidnightIn("America/Los_Angeles", new Date("2026-06-15T20:00:00Z"));
    expect(reset.toISOString()).toBe("2026-06-16T07:00:00.000Z");
  });

  it("holds through a standard-time boundary", () => {
    // 2026-12-26T20:00Z is 12:00 in Los Angeles (PST, UTC-8): reset at 08:00Z next day.
    const reset = nextMidnightIn("America/Los_Angeles", new Date("2026-12-26T20:00:00Z"));
    expect(reset.toISOString()).toBe("2026-12-27T08:00:00.000Z");
  });
});

describe("ApiKeyPool", () => {
  it("rotates round-robin so no single key absorbs the per-minute limit", () => {
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["k1", "k2", "k3"] });
    const labels = [pool.acquire(), pool.acquire(), pool.acquire(), pool.acquire()].map(
      (lease) => lease?.label,
    );
    expect(labels).toEqual(["gemini-1", "gemini-2", "gemini-3", "gemini-1"]);
  });

  it("parks a daily-capped key until the quota resets, not for a minute", () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["k1"] });
    const lease = pool.acquire(now);
    pool.reportRateLimited(lease!.keyHash, { scope: "day", retryAfterMs: 33_000 }, now);

    const [state] = pool.snapshot(now);
    expect(state?.status).toBe("exhausted");
    expect(state?.cooldownUntil?.toISOString()).toBe("2026-12-27T08:00:00.000Z");
    expect(pool.hasAvailableKey(now)).toBe(false);
  });

  it("returns a per-minute key to rotation once its delay has passed", () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["k1"] });
    pool.reportRateLimited(
      pool.acquire(now)!.keyHash,
      { scope: "minute", retryAfterMs: 30_000 },
      now,
    );

    expect(pool.hasAvailableKey(now)).toBe(false);
    expect(pool.hasAvailableKey(new Date("2026-12-26T20:00:31Z"))).toBe(true);
  });

  it("never returns a disabled key, however long anyone waits", () => {
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["k1", "k2"] });
    pool.reportInvalid(pool.acquire()!.keyHash, "API_KEY_INVALID");

    const far = new Date(Date.now() + 90 * 24 * 60 * 60 * 1_000);
    expect(pool.availableCount(far)).toBe(1);
    expect(pool.snapshot(far).filter((key) => key.status === "disabled")).toHaveLength(1);
  });

  it("keeps a key in rotation after a fault that says nothing about quota", () => {
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["k1"] });
    pool.reportTransientFailure(pool.acquire()!.keyHash, "socket hang up");
    expect(pool.hasAvailableKey()).toBe(true);
    expect(pool.snapshot()[0]?.failureCount).toBe(1);
  });

  it("reports when the first spent key recovers", () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["k1", "k2"] });
    pool.reportRateLimited(pool.acquire(now)!.keyHash, { scope: "day" }, now);
    pool.reportRateLimited(
      pool.acquire(now)!.keyHash,
      { scope: "minute", retryAfterMs: 45_000 },
      now,
    );

    expect(pool.nextAvailableAt(now)?.toISOString()).toBe("2026-12-26T20:00:45.000Z");
  });

  it("never exposes a key in its snapshot", () => {
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["super-secret-key-abcd"] });
    const serialised = JSON.stringify(pool.snapshot());
    expect(serialised).not.toContain("super-secret-key-abcd");
    expect(serialised).toContain("…abcd");
  });

  it("restores a cooldown from the store so a restart does not retry a spent key", async () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const saved: ApiKeyState[] = [];
    const store: ApiKeyStateStore = {
      load: async () => saved,
      save: async (_provider, state) => {
        saved.splice(0, saved.length, state);
      },
    };

    const first = new ApiKeyPool({ provider: "gemini", keys: ["k1"], store });
    first.reportRateLimited(first.acquire(now)!.keyHash, { scope: "day" }, now);
    await vi.waitFor(() => expect(saved).toHaveLength(1));

    const restarted = new ApiKeyPool({ provider: "gemini", keys: ["k1"], store });
    expect(restarted.hasAvailableKey(now)).toBe(true); // nothing restored yet
    restarted.hydrate(await store.load("gemini"), now);
    expect(restarted.hasAvailableKey(now)).toBe(false);
  });

  it("ignores stored state for a key the operator has since removed", async () => {
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["kept"] });
    pool.hydrate([
      {
        keyHash: "a-hash-for-a-key-that-is-gone",
        label: "gemini-9",
        fingerprint: "…gone",
        status: "exhausted",
        cooldownUntil: new Date("2099-01-01T00:00:00Z"),
        reason: "gone",
        successCount: 0,
        failureCount: 1,
        lastUsedAt: null,
        lastErrorAt: null,
      },
    ]);
    expect(pool.size).toBe(1);
    expect(pool.hasAvailableKey()).toBe(true);
  });
});

describe("GeminiProvider key rotation", () => {
  it("moves to the next key on a 429 and succeeds without failing the job", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementationOnce(
        jsonResponse(429, quotaBody("GenerateRequestsPerDayPerProjectPerModel")),
      )
      .mockImplementationOnce(jsonResponse(200, okBody()));

    const provider = new GeminiProvider({
      keyPool: new ApiKeyPool({ provider: "gemini", keys: ["k1", "k2", "k3"] }),
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const result = await provider.complete(REQUEST);
    expect(result.text).toBe('{"ok":true}');
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const sentKeys = fetchFn.mock.calls.map(
      (call) =>
        (call[1] as RequestInit & { headers: Record<string, string> }).headers["x-goog-api-key"],
    );
    expect(sentKeys).toEqual(["k1", "k2"]);
  });

  it("tries each key at most once, then reports the pool spent with a recovery time", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementation(jsonResponse(429, quotaBody("GenerateRequestsPerDayPerProjectPerModel")));

    const provider = new GeminiProvider({
      keyPool: new ApiKeyPool({ provider: "gemini", keys: ["k1", "k2", "k3"] }),
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(provider.complete(REQUEST)).rejects.toBeInstanceOf(AIQuotaExhaustedError);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(provider.isConfigured()).toBe(false);
    expect(provider.hasKeys()).toBe(true);

    await expect(provider.complete(REQUEST)).rejects.toMatchObject({
      name: "AIQuotaExhaustedError",
      retryAt: expect.any(Date),
    });
    // The second call found no usable key and made no request.
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("skips a rejected key for good and uses the next one", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementationOnce(
        jsonResponse(400, { error: { status: "INVALID_ARGUMENT", message: "API key not valid" } }),
      )
      .mockImplementation(jsonResponse(200, okBody()));

    const pool = new ApiKeyPool({ provider: "gemini", keys: ["bad", "good"] });
    const provider = new GeminiProvider({
      keyPool: pool,
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await provider.complete(REQUEST);
    await provider.complete(REQUEST);

    expect(pool.snapshot().find((key) => key.label === "gemini-1")?.status).toBe("disabled");
    expect(
      fetchFn.mock.calls.map(
        (call) =>
          (call[1] as RequestInit & { headers: Record<string, string> }).headers["x-goog-api-key"],
      ),
    ).toEqual(["bad", "good", "good"]);
  });

  it("does not burn the pool on a provider outage", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementation(jsonResponse(503, { error: { message: "overloaded" } }));
    const pool = new ApiKeyPool({ provider: "gemini", keys: ["k1", "k2"] });
    const provider = new GeminiProvider({
      keyPool: pool,
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    await expect(provider.complete(REQUEST)).rejects.toThrow(/overloaded/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(pool.availableCount()).toBe(2);
  });

  it("never puts a key in the error it throws", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementation(jsonResponse(429, quotaBody("GenerateRequestsPerDayPerProjectPerModel")));
    const provider = new GeminiProvider({
      keyPool: new ApiKeyPool({ provider: "gemini", keys: ["AIzaTOPSECRETVALUE"] }),
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    const error = await provider.complete(REQUEST).catch((thrown: Error) => thrown);
    expect(error).toBeInstanceOf(AIQuotaExhaustedError);
    expect((error as Error).message).toContain("out of quota");
    expect((error as Error).message).not.toContain("AIzaTOPSECRETVALUE");
  });
});

describe("createAIProviders", () => {
  it("builds a pool from GEMINI_API_KEYS", () => {
    const { provider, geminiKeyPool } = createAIProviders({ GEMINI_API_KEYS: "k1,k2,k3" });
    expect(geminiKeyPool?.size).toBe(3);
    expect(provider?.isConfigured()).toBe(true);
  });

  it("merges the single-key variable with the list", () => {
    const { geminiKeyPool } = createAIProviders({ GEMINI_API_KEYS: "k1,k2", GEMINI_API_KEY: "k3" });
    expect(geminiKeyPool?.size).toBe(3);
  });

  it("returns no provider when nothing is configured", () => {
    const bundle = createAIProviders({});
    expect(bundle.provider).toBeNull();
    expect(bundle.geminiKeyPool).toBeNull();
  });

  it("still returns the chain when every key is spent, so a reset is picked up", () => {
    const { provider, geminiKeyPool } = createAIProviders({ GEMINI_API_KEYS: "k1" });
    geminiKeyPool?.reportRateLimited(geminiKeyPool.acquire()!.keyHash, { scope: "day" });

    expect(provider).not.toBeNull();
    expect(provider?.isConfigured()).toBe(false);
  });
});
