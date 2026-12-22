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
