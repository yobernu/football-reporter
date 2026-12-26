import { Queue, Worker, type JobsOptions, type Processor } from "bullmq";
import { z } from "zod";

export const QUEUE_NAMES = {
  SOURCE_COLLECT: "source-collect",
  NEWS_NORMALIZE: "news-normalize",
  NEWS_DEDUPLICATE: "news-deduplicate",
  NEWS_CLASSIFY: "news-classify",
  STORY_MATCH: "story-match",
  STORY_EVALUATE_EVIDENCE: "story-evaluate-evidence",
  REPORT_GENERATE: "report-generate",
  REPORT_VALIDATE: "report-validate",
  REPORT_UPDATE: "report-update",
  REPORT_PUBLISH: "report-publish",
  REPORT_RECHECK: "report-recheck",
  REPORT_CORRECT: "report-correct",
} as const;

export const sourceCollectPayloadSchema = z.object({
  sourceId: z.string().uuid(),
  triggeredBy: z.enum(["scheduler", "manual"]).default("scheduler"),
  processingJobId: z.string().uuid().optional(),
});
export type SourceCollectPayload = z.infer<typeof sourceCollectPayloadSchema>;

export const newsItemJobPayloadSchema = z.object({
  newsItemId: z.string().uuid(),
  processingJobId: z.string().uuid().optional(),
});
export type NewsItemJobPayload = z.infer<typeof newsItemJobPayloadSchema>;

export const storyJobPayloadSchema = z.object({
  storyId: z.string().uuid(),
  processingJobId: z.string().uuid().optional(),
});
export type StoryJobPayload = z.infer<typeof storyJobPayloadSchema>;

export const reportJobPayloadSchema = z.object({
  reportId: z.string().uuid(),
  processingJobId: z.string().uuid().optional(),
});
export type ReportJobPayload = z.infer<typeof reportJobPayloadSchema>;

export const reportPublishPayloadSchema = z.object({
  reportId: z.string().uuid(),
  trigger: z.enum(["automatic", "manual"]).default("automatic"),
  processingJobId: z.string().uuid().optional(),
});
export type ReportPublishPayload = z.infer<typeof reportPublishPayloadSchema>;

export const reportCorrectPayloadSchema = z.object({
  reportId: z.string().uuid(),
  editedBy: z.string().min(1),
  correctionReason: z.string().min(3).max(500),
  title: z.string().min(1).max(200).optional(),
  summary: z.string().min(1).max(500).optional(),
  body: z.string().min(1).max(20_000).optional(),
  processingJobId: z.string().uuid().optional(),
});
export type ReportCorrectPayload = z.infer<typeof reportCorrectPayloadSchema>;

export interface RedisConnectionOptions {
  host: string;
  port: number;
  password?: string;
}

export function getRedisConnection(
  redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379",
): RedisConnectionOptions {
  const parsed = new URL(redisUrl);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    ...(parsed.password ? { password: parsed.password } : {}),
  };
}

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 5_000,
  },
  removeOnComplete: { count: 200 },
  removeOnFail: { count: 500 },
};

/**
 * Builds a deduplication id for a job.
 *
 * BullMQ rejects a custom job id that contains a colon, with one exception it kept for
 * backwards compatibility: an id that splits into exactly three colon-separated parts is
 * allowed. Two-part ids like `normalize:<uuid>` therefore throw at enqueue time, while
 * three-part ids like `sched:<uuid>:<bucket>` happen to pass — a difference nothing in a
 * type signature or a unit test would show you, because the rule lives inside `queue.add`.
 * BullMQ's own source marks the exception for removal in its next breaking change.
 *
 * So no caller builds these by hand. Parts are joined with a hyphen, and a part carrying a
 * colon is rejected here, where the stack trace still points at the caller.
 */
export function jobKey(...parts: Array<string | number>): string {
  const rendered = parts.map((part) => String(part));

  for (const part of rendered) {
    if (part.includes(":")) {
      throw new Error(`Job key part must not contain ":" (got ${JSON.stringify(part)})`);
    }
    if (part.length === 0) {
      throw new Error("Job key parts must not be empty");
    }
  }

  return rendered.join("-");
}

export function createQueue<TData>(name: string, connection = getRedisConnection()): Queue<TData> {
  return new Queue<TData>(name, {
    connection,
    defaultJobOptions: DEFAULT_JOB_OPTIONS,
  });
}

export function createWorker<TData>(
  name: string,
  processor: Processor<TData>,
  options: { concurrency?: number; connection?: RedisConnectionOptions } = {},
): Worker<TData> {
  return new Worker<TData>(name, processor, {
    connection: options.connection ?? getRedisConnection(),
    concurrency: options.concurrency ?? 3,
  });
}

export interface QueueDepth {
  queue: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
}

/**
 * Backlog per queue, for the operations console.
 *
 * `processing_jobs` only mirrors source collection, so the admin job table alone cannot show
 * that, say, report generation has stalled with two hundred stories waiting. This reads the
 * queues themselves.
 *
 * Each queue is opened and closed per call: this runs on an admin page view, not in a loop, and
 * holding eleven idle Redis connections in the API process to serve it would cost more than it
 * saves. A queue that cannot be reached reports zeroes rather than failing the whole page.
 */
export async function getQueueDepths(connection = getRedisConnection()): Promise<QueueDepth[]> {
  return Promise.all(
    Object.values(QUEUE_NAMES).map(async (name) => {
      const queue = new Queue(name, { connection });
      try {
        const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed");
        return {
          queue: name,
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          delayed: counts.delayed ?? 0,
          failed: counts.failed ?? 0,
        };
      } catch {
        return { queue: name, waiting: 0, active: 0, delayed: 0, failed: 0 };
      } finally {
        await queue.close();
      }
    }),
  );
}

/**
 * True when Redis answers. Used by the API's deep health check.
 *
 * Asks a real queue for its counts rather than pinging the raw client: that exercises the same
 * path the pipeline uses, so a Redis that accepts connections but rejects commands (wrong
 * database, auth expired, out of memory) reports unhealthy instead of healthy.
 */
export async function checkRedisReachable(connection = getRedisConnection()): Promise<boolean> {
  const queue = new Queue(QUEUE_NAMES.SOURCE_COLLECT, { connection });
  try {
    await queue.getJobCounts("waiting");
    return true;
  } catch {
    return false;
  } finally {
    await queue.close();
  }
}
