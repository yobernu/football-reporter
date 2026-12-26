import { getAiKeyHealth, getDailyAiSpend, readDailyCostLimit } from "@football-reporter/ai";
import { NotFoundError, ValidationError, utcNow } from "@football-reporter/core";
import {
  and,
  desc,
  eq,
  processingJobs,
  sourceFetchLogs,
  sources,
  sql,
  type Database,
} from "@football-reporter/database";
import { getQueueDepths } from "@football-reporter/queue";
import { recordAdminAction } from "./audit.module";
import type { SourceCollectEnqueuer } from "./sources.module";

const RETRYABLE_JOB_STATUSES = new Set(["FAILED", "PENDING"]);

/** Job types this console can re-enqueue. V1 only tracks source collection in `processing_jobs`. */
const RETRYABLE_JOB_TYPES = new Set(["source.collect"]);

/**
 * Newsroom health in one query (FR-OPS-005).
 * Counts are grouped server-side so the console never pages through the tables to add up rows.
 */
export async function getOperationsSummary(db: Database) {
  const [row] = await db.execute<{
    sources_total: number;
    sources_active: number;
    sources_failing: number;
    news_items_total: number;
    news_items_pending: number;
    stories_open: number;
    reports_awaiting_review: number;
    reports_published: number;
    jobs_pending: number;
    jobs_failed: number;
    kill_switch_engaged: boolean;
  }>(sql`
    SELECT
      (SELECT count(*)::int FROM sources) AS sources_total,
      (SELECT count(*)::int FROM sources WHERE is_active) AS sources_active,
      (SELECT count(*)::int FROM sources
         WHERE is_active
           AND last_failure_at IS NOT NULL
           AND (last_success_at IS NULL OR last_failure_at > last_success_at)) AS sources_failing,
      (SELECT count(*)::int FROM news_items) AS news_items_total,
      (SELECT count(*)::int FROM news_items
         WHERE processing_status NOT IN ('PROCESSED', 'FAILED')) AS news_items_pending,
      (SELECT count(*)::int FROM stories
         WHERE processing_status NOT IN ('PUBLISHED', 'DISCARDED')) AS stories_open,
      (SELECT count(*)::int FROM reports
         WHERE editorial_status IN ('NEEDS_REVIEW', 'VALIDATING', 'DRAFT')) AS reports_awaiting_review,
      (SELECT count(*)::int FROM reports
         WHERE publication_status = 'PUBLISHED') AS reports_published,
      (SELECT count(*)::int FROM processing_jobs WHERE status = 'PENDING') AS jobs_pending,
      (SELECT count(*)::int FROM processing_jobs WHERE status = 'FAILED') AS jobs_failed,
      (SELECT bool_or(global_kill_switch) FROM editorial_policies WHERE is_active)
        AS kill_switch_engaged
  `);

  // Spend and queue backlog come from outside Postgres, so neither is allowed to fail the page:
  // an operator looking at a struggling newsroom needs the numbers that *are* available.
  const [spend, queues, keyHealth] = await Promise.all([
    getDailyAiSpend(db).catch(() => ({ totalUsd: 0, unpricedRuns: 0, totalRuns: 0 })),
    getQueueDepths().catch(() => []),
    getAiKeyHealth(db).catch(() => ({
      keys: [],
      total: 0,
      available: 0,
      nextAvailableAt: null,
    })),
  ]);

  const limitUsd = readDailyCostLimit();

  return {
    summary: {
      sourcesTotal: row?.sources_total ?? 0,
      sourcesActive: row?.sources_active ?? 0,
      sourcesFailing: row?.sources_failing ?? 0,
      newsItemsTotal: row?.news_items_total ?? 0,
      newsItemsPending: row?.news_items_pending ?? 0,
      storiesOpen: row?.stories_open ?? 0,
      reportsAwaitingReview: row?.reports_awaiting_review ?? 0,
      reportsPublished: row?.reports_published ?? 0,
      jobsPending: row?.jobs_pending ?? 0,
      jobsFailed: row?.jobs_failed ?? 0,
      killSwitchEngaged: row?.kill_switch_engaged ?? false,
      queueBacklog: queues.reduce((total, queue) => total + queue.waiting + queue.delayed, 0),
      queueFailed: queues.reduce((total, queue) => total + queue.failed, 0),
    },
    aiSpend: {
      todayUsd: Number(spend.totalUsd.toFixed(4)),
      dailyLimitUsd: limitUsd,
      // Null rather than 0 when no limit is set, so the console shows "no limit" and not "0% of
      // budget used", which would read as the opposite of what it means.
      budgetUsedFraction:
        limitUsd === null ? null : Number(Math.min(1, spend.totalUsd / limitUsd).toFixed(4)),
      runsToday: spend.totalRuns,
      // Calls on a model with no price entry. Their cost is real but is not in the total, so a
      // non-zero figure here means the daily total is an undercount.
      unpricedRunsToday: spend.unpricedRuns,
    },
    // Which provider keys still have quota. On the free tier this, not the spend ceiling, is
    // what decides whether the newsroom can write anything: once every key is out, report
    // generation is paused by the worker until the quota resets. An empty list means no key
    // has been used yet (or none is configured), not that every key is spent.
    aiKeys: keyHealth,
    queues,
  };
}

/** Per-task AI usage for the day, so an operator can see which stage is spending the budget. */
export async function getAiUsageBreakdown(db: Database) {
  const rows = await db.execute<{
    task_type: string;
    runs: number;
    failures: number;
    input_tokens: number;
    output_tokens: number;
    cost_usd: string;
    avg_latency_ms: number | null;
  }>(sql`
    SELECT
      task_type,
      count(*)::int AS runs,
      count(*) FILTER (WHERE status = 'FAILED')::int AS failures,
      coalesce(sum(input_tokens), 0)::int AS input_tokens,
      coalesce(sum(output_tokens), 0)::int AS output_tokens,
      coalesce(sum(estimated_cost_usd), 0)::text AS cost_usd,
      avg(latency_ms)::int AS avg_latency_ms
    FROM ai_runs
    WHERE started_at >= date_trunc('day', now() AT TIME ZONE 'utc')
    GROUP BY task_type
    ORDER BY cost_usd DESC
  `);

  return {
    tasks: rows.map((row) => ({
      taskType: row.task_type,
      runs: row.runs,
      failures: row.failures,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      costUsd: Number(row.cost_usd),
      avgLatencyMs: row.avg_latency_ms,
    })),
  };
}

export interface ProcessingJobFilter {
  status?: string;
  jobType?: string;
  page?: number;
  pageSize?: number;
}

/** Failed and pending background jobs, newest first (FR-OPS-005). */
export async function listProcessingJobs(db: Database, filter: ProcessingJobFilter = {}) {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 50));

  const conditions = [
    filter.status ? eq(processingJobs.status, filter.status) : undefined,
    filter.jobType ? eq(processingJobs.jobType, filter.jobType) : undefined,
  ].filter((condition) => condition !== undefined);

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select()
    .from(processingJobs)
    .where(where)
    .orderBy(desc(processingJobs.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(processingJobs)
    .where(where);

  return {
    jobs: rows.map((job) => ({
      ...job,
      retryable: RETRYABLE_JOB_STATUSES.has(job.status) && RETRYABLE_JOB_TYPES.has(job.jobType),
      attemptsExhausted: job.attempts >= job.maxAttempts,
    })),
    pagination: { page, pageSize, total: countRow?.total ?? 0 },
  };
}

/**
 * Re-enqueues a failed job (FR-OPS-006).
 *
 * The attempt counter is reset and the row returns to PENDING before the job is queued, so a
 * worker that picks it up immediately sees a consistent record. The queue is the authority on
 * execution; this only makes the job eligible again.
 */
export async function retryProcessingJob(
  db: Database,
  enqueuer: SourceCollectEnqueuer,
  adminUserId: string,
  jobId: string,
) {
  const [job] = await db.select().from(processingJobs).where(eq(processingJobs.id, jobId)).limit(1);

  if (!job) {
    throw new NotFoundError("ProcessingJob", jobId);
  }

  if (!RETRYABLE_JOB_TYPES.has(job.jobType)) {
    throw new ValidationError(`Job type "${job.jobType}" cannot be retried from the console`);
  }

  if (!RETRYABLE_JOB_STATUSES.has(job.status)) {
    throw new ValidationError(`Only failed or pending jobs can be retried (job is ${job.status})`);
  }

  const sourceId = typeof job.payload.sourceId === "string" ? job.payload.sourceId : null;
  if (!sourceId) {
    throw new ValidationError("This job has no source to collect from");
  }

  const now = utcNow();
  await db
    .update(processingJobs)
    .set({
      status: "PENDING",
      attempts: 0,
      lastError: null,
      startedAt: null,
      completedAt: null,
      scheduledAt: now,
    })
    .where(eq(processingJobs.id, jobId));

  await enqueuer.enqueue({ sourceId, triggeredBy: "manual", processingJobId: jobId });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "job.retry",
    resourceType: "processing_job",
    resourceId: jobId,
    metadata: { jobType: job.jobType, sourceId },
  });

  return { retried: true, jobId, jobType: job.jobType };
}

/**
 * Per-source collection health (FR-OPS-001, FR-OPS-008).
 *
 * `health` is derived from the source's own last outcome, not from a global counter, so one
 * failing feed is visibly isolated from the rest of the newsroom.
 */
export async function listSourceHealth(db: Database) {
  const rows = await db
    .select({
      id: sources.id,
      name: sources.name,
      sourceType: sources.sourceType,
      reliabilityLevel: sources.reliabilityLevel,
      isActive: sources.isActive,
      collectionIntervalSeconds: sources.collectionIntervalSeconds,
      lastSuccessAt: sources.lastSuccessAt,
      lastFailureAt: sources.lastFailureAt,
    })
    .from(sources)
    .orderBy(sources.name);

  // Recent outcomes per source, for a failure streak the operator can act on.
  const recent = await db
    .select({
      sourceId: sourceFetchLogs.sourceId,
      attempts: sql<number>`count(*)::int`,
      failures: sql<number>`count(*) FILTER (WHERE ${sourceFetchLogs.status} <> 'SUCCESS')::int`,
      lastErrorMessage: sql<
        string | null
      >`(array_agg(${sourceFetchLogs.errorMessage} ORDER BY ${sourceFetchLogs.startedAt} DESC))[1]`,
      lastHttpStatus: sql<
        number | null
      >`(array_agg(${sourceFetchLogs.httpStatus} ORDER BY ${sourceFetchLogs.startedAt} DESC))[1]`,
    })
    .from(sourceFetchLogs)
    .where(sql`${sourceFetchLogs.startedAt} > now() - interval '24 hours'`)
    .groupBy(sourceFetchLogs.sourceId);

  const recentBySource = new Map(recent.map((entry) => [entry.sourceId, entry]));
  const now = Date.now();

  return {
    sources: rows.map((source) => {
      const stats = recentBySource.get(source.id);
      const lastSuccess = source.lastSuccessAt?.getTime() ?? null;
      const lastFailure = source.lastFailureAt?.getTime() ?? null;
      const failingNow =
        lastFailure !== null && (lastSuccess === null || lastFailure > lastSuccess);

      // Two intervals without a success is late enough to be worth an operator's attention.
      const staleAfterMs = source.collectionIntervalSeconds * 2 * 1000;
      const stale = lastSuccess === null || now - lastSuccess > staleAfterMs;

      let health: "healthy" | "degraded" | "failing" | "stale" | "inactive";
      if (!source.isActive) {
        health = "inactive";
      } else if (failingNow) {
        health = "failing";
      } else if (stale) {
        health = "stale";
      } else if ((stats?.failures ?? 0) > 0) {
        health = "degraded";
      } else {
        health = "healthy";
      }

      return {
        ...source,
        health,
        attempts24h: stats?.attempts ?? 0,
        failures24h: stats?.failures ?? 0,
        lastErrorMessage: stats?.lastErrorMessage ?? null,
        lastHttpStatus: stats?.lastHttpStatus ?? null,
      };
    }),
  };
}
