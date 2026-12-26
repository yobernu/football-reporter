import { ApiKeyPool } from "@football-reporter/ai";
import { describe, expect, it } from "vitest";
import { AiKeyWatch, type PausableWorker } from "../src/ai-key-watch";

function fakeWorker(): PausableWorker & { pauseCalls: number; resumeCalls: number } {
  let paused = false;
  return {
    pauseCalls: 0,
    resumeCalls: 0,
    async pause() {
      paused = true;
      this.pauseCalls += 1;
    },
    resume() {
      paused = false;
      this.resumeCalls += 1;
    },
    isPaused: () => paused,
  };
}

function watcher(keys: string[], now: () => Date) {
  const pool = new ApiKeyPool({ provider: "gemini", keys });
  const generate = fakeWorker();
  const update = fakeWorker();
  const lines: Record<string, unknown>[] = [];

  const watch = new AiKeyWatch({
    pool,
    gated: [
      ["report.generate", generate],
      ["report.update", update],
    ],
    now,
    log: (line) => lines.push(line),
  });

  return { pool, generate, update, watch, lines };
}

describe("AiKeyWatch", () => {
  it("leaves the queues running while any key has quota", async () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const { pool, generate, watch } = watcher(["k1", "k2"], () => now);
    pool.reportRateLimited(pool.acquire(now)!.keyHash, { scope: "day" }, now);

    const status = await watch.sync();
    expect(status.availableKeys).toBe(1);
    expect(status.paused).toBe(false);
    expect(generate.isPaused()).toBe(false);
  });

  it("pauses report generation once every key is spent, and says when it resumes", async () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const { pool, generate, update, watch, lines } = watcher(["k1", "k2"], () => now);
    for (const _ of [0, 1]) {
      pool.reportRateLimited(pool.acquire(now)!.keyHash, { scope: "day" }, now);
    }

    const status = await watch.sync();
    expect(status.paused).toBe(true);
    expect(generate.isPaused()).toBe(true);
    expect(update.isPaused()).toBe(true);
    expect(status.nextAvailableAt?.toISOString()).toBe("2026-12-27T08:00:00.000Z");
    expect(lines.at(-1)?.msg).toContain("2026-12-27T08:00:00.000Z");
  });

  it("resumes on its own when a cooldown expires", async () => {
    let now = new Date("2026-12-26T20:00:00Z");
    const { pool, generate, watch } = watcher(["k1"], () => now);
    pool.reportRateLimited(
      pool.acquire(now)!.keyHash,
      { scope: "minute", retryAfterMs: 60_000 },
      now,
    );

    expect((await watch.sync()).paused).toBe(true);

    now = new Date("2026-12-26T20:01:01Z");
    const resumed = await watch.sync();
    expect(resumed.paused).toBe(false);
    expect(generate.isPaused()).toBe(false);
    expect(generate.resumeCalls).toBe(1);
  });

  it("acts only on a change, so a half-minute sweep is quiet", async () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const { pool, generate, watch, lines } = watcher(["k1"], () => now);
    pool.reportRateLimited(pool.acquire(now)!.keyHash, { scope: "day" }, now);

    await watch.sync();
    await watch.sync();
    await watch.sync();

    expect(generate.pauseCalls).toBe(1);
    expect(lines).toHaveLength(1);
  });

  it("never pauses an install that runs with no keys at all", async () => {
    const now = new Date("2026-12-26T20:00:00Z");
    const { generate, watch } = watcher([], () => now);

    const status = await watch.sync();
    expect(status.paused).toBe(false);
    expect(generate.isPaused()).toBe(false);
  });

  it("logs a key transition without the key", () => {
    const { pool, watch, lines } = watcher(["super-secret-key-wxyz"], () => new Date());
    watch.onKeyStateChange(pool.snapshot()[0]!, "available");

    const line = JSON.stringify(lines.at(-1));
    expect(line).not.toContain("super-secret-key-wxyz");
    expect(line).toContain("…wxyz");
  });
});
