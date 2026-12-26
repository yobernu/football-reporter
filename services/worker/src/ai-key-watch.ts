import type { ApiKeyPool, ApiKeyState } from "@football-reporter/ai";

/**
 * Watches the AI key pool and stops the queues that cannot work without a model.
 *
 * The newsroom runs on free-tier keys, which means it runs on a budget of requests per day. When
 * that budget is gone, the right behaviour is not to keep calling — every call is a guaranteed
 * 429, and three retries per job turn one spent key into thousands of pointless requests — nor
 * to fail the jobs, which would discard stories that are perfectly publishable tomorrow. It is
 * to stop pulling work until a key's quota resets.
 *
 * Only the queues that *require* a model are gated:
 *
 * - **Gated**: report generation and report updates. Neither has a fallback. Without a model
 *   they can only mark the story skipped, and a skipped story is one the newsroom quietly
 *   declined to cover.
 * - **Not gated**: collection, normalisation, deduplication, classification, story matching,
 *   evidence evaluation, validation and publishing. Each of these either needs no model or
 *   falls back to a deterministic path — the alias table, source reliability, the rule engine.
 *   Pausing them would turn a degraded newsroom into a stopped one, and would also stop the
 *   validation rules that keep a wrong article off the site.
 *
 * Paused jobs stay in their queue. Nothing is lost, and the backlog drains in order once a key
 * comes back.
 */

/** A BullMQ worker, narrowed to what the gate touches, so tests can pass a plain object. */
export interface PausableWorker {
  pause(doNotWaitActive?: boolean): Promise<void>;
  resume(): void;
  isPaused(): boolean;
}

export interface AiKeyWatchOptions {
  pool: ApiKeyPool;
  /** Queues to pause while no key has quota, each with the name used in logs. */
  gated: ReadonlyArray<readonly [name: string, worker: PausableWorker]>;
  /** How often to re-check. A minute is enough: the shortest cooldown is a per-minute limit. */
  intervalMs?: number;
  log?: (line: Record<string, unknown>) => void;
  now?: () => Date;
}

export interface AiKeyWatchStatus {
  availableKeys: number;
  totalKeys: number;
  paused: boolean;
  nextAvailableAt: Date | null;
}

const DEFAULT_INTERVAL_MS = 30_000;

function defaultLog(line: Record<string, unknown>): void {
  const level =
    line.level === "error" ? console.error : line.level === "warn" ? console.warn : console.info;
  level(JSON.stringify(line));
}

export class AiKeyWatch {
  private readonly pool: ApiKeyPool;
  private readonly gated: ReadonlyArray<readonly [string, PausableWorker]>;
  private readonly intervalMs: number;
  private readonly log: (line: Record<string, unknown>) => void;
  private readonly now: () => Date;
  private timer: ReturnType<typeof setInterval> | null = null;
  private paused = false;

  constructor(options: AiKeyWatchOptions) {
    this.pool = options.pool;
    this.gated = options.gated;
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.log = options.log ?? defaultLog;
    this.now = options.now ?? (() => new Date());
  }

  /** Logs one line per key transition. Carries the label and fingerprint, never the key. */
  onKeyStateChange(state: ApiKeyState, previous: string): void {
    const spent = state.status === "exhausted" || state.status === "disabled";
    this.log({
      level: spent ? "warn" : "info",
      service: "worker",
      job: "ai.keys",
      key: `${state.label} (${state.fingerprint})`,
      from: previous,
      to: state.status,
      cooldownUntil: state.cooldownUntil?.toISOString() ?? null,
      reason: state.reason,
      msg: `AI key ${state.label} is now ${state.status}`,
    });
  }

  /**
   * Brings the gated queues in line with what the pool can serve, and reports what it did.
   *
   * Idempotent: it compares the pool's answer with the gate's current position and acts only on
   * a change, so running it every half minute costs one in-memory check and no log noise.
   */
  async sync(): Promise<AiKeyWatchStatus> {
    const now = this.now();
    const availableKeys = this.pool.availableCount(now);
    const shouldPause = availableKeys === 0 && this.pool.size > 0;
    const nextAvailableAt = this.pool.nextAvailableAt(now);

    if (shouldPause && !this.paused) {
      // `true` tells BullMQ not to wait for in-flight jobs: an active generation already has a
      // leased key and should be allowed to finish, while no new job is picked up.
      await Promise.all(this.gated.map(([, worker]) => worker.pause(true)));
      this.paused = true;
      this.log({
        level: "warn",
        service: "worker",
        job: "ai.keys",
        queues: this.gated.map(([name]) => name),
        nextAvailableAt: nextAvailableAt?.toISOString() ?? null,
        keyStatuses: this.pool.snapshot(now).map((key) => `${key.label}=${key.status}`),
        msg: nextAvailableAt
          ? `Every AI key is out of quota; report generation paused until ${nextAvailableAt.toISOString()}`
          : "Every AI key is out of quota; report generation paused",
      });
    } else if (!shouldPause && this.paused) {
      for (const [, worker] of this.gated) {
        worker.resume();
      }
      this.paused = false;
      this.log({
        level: "info",
        service: "worker",
        job: "ai.keys",
        queues: this.gated.map(([name]) => name),
        availableKeys,
        msg: "An AI key has quota again; report generation resumed",
      });
    }

    return { availableKeys, totalKeys: this.pool.size, paused: this.paused, nextAvailableAt };
  }

  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.sync().catch((error: unknown) => {
        this.log({
          level: "error",
          service: "worker",
          job: "ai.keys",
          msg: error instanceof Error ? error.message : String(error),
        });
      });
    }, this.intervalMs);
    // The sweep must not hold the process open on its own; the workers do that.
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
