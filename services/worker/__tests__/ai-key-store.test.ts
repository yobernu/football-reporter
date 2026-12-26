import {
  ApiKeyPool,
  PostgresApiKeyStateStore,
  getAiKeyHealth,
  hashApiKey,
  pruneRemovedKeys,
} from "@football-reporter/ai";
import { aiKeyStates, createDb, eq } from "@football-reporter/database";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

/**
 * Integration cover for the one thing that only PostgreSQL can prove: that a worker which
 * restarts while its keys are spent comes back knowing they are spent. The pool's own rules are
 * unit-tested in `packages/ai`; this is about the round trip.
 */

const { db, client } = createDb();

// Namespaced so these rows can never collide with a real `gemini` pool in the same database.
const PROVIDER = "test-gemini";

async function cleanUp() {
  await db.delete(aiKeyStates).where(eq(aiKeyStates.provider, PROVIDER));
}

afterEach(cleanUp);

afterAll(async () => {
  await cleanUp();
  await client.end();
});

describe("PostgresApiKeyStateStore", () => {
  it("carries a spent key's cooldown across a restart", async () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const store = new PostgresApiKeyStateStore(db);

    const before = new ApiKeyPool({ provider: PROVIDER, keys: ["k1", "k2"], store });
    before.reportRateLimited(before.acquire(now)!.keyHash, { scope: "day" }, now);
    await vi.waitFor(async () => expect(await store.load(PROVIDER)).toHaveLength(1));

    const after = new ApiKeyPool({ provider: PROVIDER, keys: ["k1", "k2"], store });
    after.hydrate(await store.load(PROVIDER), now);

    expect(after.availableCount(now)).toBe(1);
    expect(after.snapshot(now).find((key) => key.status === "exhausted")?.cooldownUntil).toEqual(
      new Date("2026-12-27T08:00:00.000Z"),
    );
  });

  it("stores a hash and a fingerprint, never the key", async () => {
    const store = new PostgresApiKeyStateStore(db);
    const pool = new ApiKeyPool({ provider: PROVIDER, keys: ["AIza-NOT-IN-THE-DATABASE"], store });
    pool.reportSuccess(pool.acquire()!.keyHash);

    await vi.waitFor(async () => expect(await store.load(PROVIDER)).toHaveLength(1));

    const [row] = await db.select().from(aiKeyStates).where(eq(aiKeyStates.provider, PROVIDER));
    expect(JSON.stringify(row)).not.toContain("AIza-NOT-IN-THE-DATABASE");
    expect(row?.keyHash).toBe(hashApiKey("AIza-NOT-IN-THE-DATABASE"));
    expect(row?.fingerprint).toBe("…BASE");
  });

  it("forgets a key the operator has removed, and keeps the ones still configured", async () => {
    const store = new PostgresApiKeyStateStore(db);
    const pool = new ApiKeyPool({ provider: PROVIDER, keys: ["keep", "drop"], store });
    pool.reportSuccess(hashApiKey("keep"));
    pool.reportSuccess(hashApiKey("drop"));
    await vi.waitFor(async () => expect(await store.load(PROVIDER)).toHaveLength(2));

    const removed = await pruneRemovedKeys(db, PROVIDER, [hashApiKey("keep")]);

    expect(removed).toBe(1);
    expect((await store.load(PROVIDER)).map((state) => state.keyHash)).toEqual([
      hashApiKey("keep"),
    ]);
  });

  it("reports a cooldown that has already passed as available", async () => {
    const store = new PostgresApiKeyStateStore(db);
    const pool = new ApiKeyPool({ provider: PROVIDER, keys: ["k1"], store });
    pool.reportRateLimited(pool.acquire()!.keyHash, { scope: "minute", retryAfterMs: 1_000 });
    await vi.waitFor(async () => expect(await store.load(PROVIDER)).toHaveLength(1));

    const later = new Date(Date.now() + 60_000);
    const health = await getAiKeyHealth(db, later);
    const key = health.keys.find((candidate) => candidate.provider === PROVIDER);

    expect(key?.status).toBe("available");
    expect(key?.cooldownUntil).toBeNull();
  });
});
