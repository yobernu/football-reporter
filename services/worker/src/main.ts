import {
  PostgresApiKeyStateStore,
  createAIProviders,
  pruneRemovedKeys,
  type AIProviderEnv,
} from "@football-reporter/ai";
import {
  EnvironmentError,
  WORKER_ENV_REQUIREMENTS,
  assertEnvironment,
} from "@football-reporter/core";
import { createDb } from "@football-reporter/database";
import { createDefaultSourceProviders } from "@football-reporter/news-sources";
import {
  QUEUE_NAMES,
  type NewsItemJobPayload,
  type ReportCorrectPayload,
  type ReportJobPayload,
  type ReportPublishPayload,
  type SourceCollectPayload,
  type StoryJobPayload,
  createQueue,
  jobKey,
  createWorker,
  newsItemJobPayloadSchema,
  reportCorrectPayloadSchema,
  reportJobPayloadSchema,
  reportPublishPayloadSchema,
  sourceCollectPayloadSchema,
  storyJobPayloadSchema,
} from "@football-reporter/queue";
import { classifyNewsItemById } from "./jobs/classify-news-item";
import { collectSourceOnce, findUnqueuedNewsItemIds } from "./jobs/collect-source";
import { deduplicateNewsItemById } from "./jobs/deduplicate-news-item";
import { evaluateStoryEvidence } from "./jobs/evaluate-story-evidence";
import { correctReportById } from "./jobs/correct-report";
import { generateReportForStory } from "./jobs/generate-report";
import { matchNewsItemToStory } from "./jobs/match-story";
import { normalizeNewsItemById } from "./jobs/normalize-news-item";
import { publishReportById } from "./jobs/publish-report";
import { findDueSources } from "./jobs/schedule-sources";
import { updateReportFromEvidence } from "./jobs/update-report";
import { recheckReportById, validateReportById } from "./jobs/validate-report";
import { syncFixtures } from "./jobs/sync-fixtures";
import { AiKeyWatch } from "./ai-key-watch";

// Fail the deploy, not the first job: a worker that boots without Redis silently collects
// nothing, which looks identical to a quiet news day.
try {
  assertEnvironment(WORKER_ENV_REQUIREMENTS);
} catch (error) {
  if (error instanceof EnvironmentError) {
    console.error(
      JSON.stringify({
        level: "fatal",
        service: "worker",
        problems: error.problems,
        msg: error.message,
      }),
    );
    process.exit(1);
  }
  throw error;
}

const { db, client: pgClient } = createDb();
const providers = createDefaultSourceProviders(fetch, {
  allowLocalhost: process.env.NODE_ENV !== "production",
});

// Key quota state is persisted so a restart does not forget which keys are spent: a free-tier
// daily quota resets once a day, and rediscovering exhaustion after every deploy would cost a
// wasted call per key and leave the pipeline looking healthy while it generated nothing.
const keyStateStore = new PostgresApiKeyStateStore(db);
const { provider: aiProvider, geminiKeyPool } = createAIProviders(process.env as AIProviderEnv, {
  keyStateStore,
  onKeyStateChange: (state, previous) => keyWatch?.onKeyStateChange(state, previous),
});

const sourceCollectQueue = createQueue<SourceCollectPayload>(QUEUE_NAMES.SOURCE_COLLECT);
const newsNormalizeQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_NORMALIZE);
const newsDeduplicateQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_DEDUPLICATE);
const newsClassifyQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_CLASSIFY);
const storyMatchQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.STORY_MATCH);
const storyEvidenceQueue = createQueue<StoryJobPayload>(QUEUE_NAMES.STORY_EVALUATE_EVIDENCE);
const reportGenerateQueue = createQueue<StoryJobPayload>(QUEUE_NAMES.REPORT_GENERATE);
const reportValidateQueue = createQueue<ReportJobPayload>(QUEUE_NAMES.REPORT_VALIDATE);
const reportUpdateQueue = createQueue<ReportJobPayload>(QUEUE_NAMES.REPORT_UPDATE);
const reportRecheckQueue = createQueue<ReportJobPayload>(QUEUE_NAMES.REPORT_RECHECK);
const reportPublishQueue = createQueue<ReportPublishPayload>(QUEUE_NAMES.REPORT_PUBLISH);
const reportCorrectQueue = createQueue<ReportCorrectPayload>(QUEUE_NAMES.REPORT_CORRECT);

const collectWorker = createWorker<SourceCollectPayload>(
  QUEUE_NAMES.SOURCE_COLLECT,
  async (job) => {
    const payload = sourceCollectPayloadSchema.parse(job.data);
    const result = await collectSourceOnce(
      db,
      providers,
      payload.sourceId,
      payload.processingJobId,
    );
    // Queue from the database, not from what this run happened to insert: a retried or
    // interrupted collection inserts nothing the second time, and anything stored by the
    // attempt that died would otherwise sit at COLLECTED forever. The job id keeps a
    // re-queue idempotent.
    const pendingIds = await findUnqueuedNewsItemIds(db, payload.sourceId);
    for (const newsItemId of pendingIds) {
      await newsNormalizeQueue.add(
        "normalize",
        { newsItemId },
        { jobId: jobKey("normalize", newsItemId) },
      );
    }

    return { ...result, itemsQueued: pendingIds.length };
  },
  { concurrency: 4 },
);

const normalizeWorker = createWorker<NewsItemJobPayload>(
  QUEUE_NAMES.NEWS_NORMALIZE,
  async (job) => {
    const payload = newsItemJobPayloadSchema.parse(job.data);
    const item = await normalizeNewsItemById(db, payload.newsItemId);
    await newsDeduplicateQueue.add(
      "deduplicate",
      { newsItemId: item.id },
      { jobId: jobKey("deduplicate", item.id) },
    );
    return { newsItemId: item.id, status: item.processingStatus };
  },
  { concurrency: 6 },
);

const deduplicateWorker = createWorker<NewsItemJobPayload>(
  QUEUE_NAMES.NEWS_DEDUPLICATE,
  async (job) => {
    const payload = newsItemJobPayloadSchema.parse(job.data);
    const item = await deduplicateNewsItemById(db, payload.newsItemId);

    // Duplicates stop here; only unique items are worth classifying.
    if (!item.isDuplicate) {
      await newsClassifyQueue.add(
        "classify",
        { newsItemId: item.id },
        { jobId: jobKey("classify", item.id) },
      );
    }

    return {
      newsItemId: item.id,
      isDuplicate: item.isDuplicate,
      status: item.processingStatus,
    };
  },
  { concurrency: 6 },
);

const classifyWorker = createWorker<NewsItemJobPayload>(
  QUEUE_NAMES.NEWS_CLASSIFY,
  async (job) => {
    const payload = newsItemJobPayloadSchema.parse(job.data);
    const result = await classifyNewsItemById(db, payload.newsItemId, { aiProvider });
    if (!result.skipped || result.classification) {
      await storyMatchQueue.add(
        "match",
        { newsItemId: payload.newsItemId },
        { jobId: jobKey("story-match", payload.newsItemId) },
      );
    }
    return result;
  },
  { concurrency: 3 },
);

const storyMatchWorker = createWorker<NewsItemJobPayload>(
  QUEUE_NAMES.STORY_MATCH,
  async (job) => {
    const payload = newsItemJobPayloadSchema.parse(job.data);
    const result = await matchNewsItemToStory(db, payload.newsItemId);
    if (result.storyId) {
      // One evaluation per story per minute keeps re-runs cheap while staying current.
      const bucket = Math.floor(Date.now() / 60_000);
      await storyEvidenceQueue.add(
        "evaluate",
        { storyId: result.storyId },
        { jobId: jobKey("story-evidence", result.storyId, bucket) },
      );
    }
    return result;
  },
  { concurrency: 3 },
);

const storyEvidenceWorker = createWorker<StoryJobPayload>(
  QUEUE_NAMES.STORY_EVALUATE_EVIDENCE,
  async (job) => {
    const payload = storyJobPayloadSchema.parse(job.data);
    const result = await evaluateStoryEvidence(db, payload.storyId, { aiProvider });

    // Report generation is attempted for reviewable stories too: validation, not generation,
    // decides whether a weakly evidenced story can ever be published (Flow B).
    if (result.storyStatus === "VERIFIED" || result.storyStatus === "NEEDS_REVIEW") {
      await reportGenerateQueue.add(
        "generate",
        { storyId: payload.storyId },
        { jobId: jobKey("report-generate", payload.storyId) },
      );
    }

    return result;
  },
  { concurrency: 2 },
);

const reportGenerateWorker = createWorker<StoryJobPayload>(
  QUEUE_NAMES.REPORT_GENERATE,
  async (job) => {
    const payload = storyJobPayloadSchema.parse(job.data);
    const result = await generateReportForStory(db, payload.storyId, { aiProvider });

    if (result.reportId && !result.skipped) {
      await reportValidateQueue.add(
        "validate",
        { reportId: result.reportId },
        { jobId: jobKey("report-validate", result.reportId) },
      );
    }

    // The story already has an article, but the evidence behind it has moved. Rewrite that
    // article rather than publishing a second one about the same event. One update per report
    // per minute keeps a burst of late coverage from queueing a rewrite per item.
    if (result.needsUpdate && result.reportId) {
      const bucket = Math.floor(Date.now() / 60_000);
      await reportUpdateQueue.add(
        "update",
        { reportId: result.reportId },
        { jobId: jobKey("report-update", result.reportId, bucket) },
      );
    }

    return result;
  },
  { concurrency: 2 },
);

const reportValidateWorker = createWorker<ReportJobPayload>(
  QUEUE_NAMES.REPORT_VALIDATE,
  async (job) => {
    const payload = reportJobPayloadSchema.parse(job.data);
    const result = await validateReportById(db, payload.reportId, { aiProvider });

    // Only a report that cleared every rule reaches the publisher; everything else waits
    // in the review queue for a human (BR-001).
    if (result.editorialStatus === "APPROVED" && result.validation.autoPublishEligible) {
      await reportPublishQueue.add(
        "publish",
        { reportId: payload.reportId, trigger: "automatic" },
        { jobId: jobKey("report-publish", payload.reportId) },
      );
    }

    return {
      reportId: result.reportId,
      editorialStatus: result.editorialStatus,
      findings: result.validation.findings.length,
    };
  },
  { concurrency: 2 },
);

const reportUpdateWorker = createWorker<ReportJobPayload>(
  QUEUE_NAMES.REPORT_UPDATE,
  async (job) => {
    const payload = reportJobPayloadSchema.parse(job.data);
    const result = await updateReportFromEvidence(db, payload.reportId, { aiProvider });

    // A rewritten article is re-validated exactly like a first draft, so an update can never
    // reach readers on weaker grounds than the original did.
    if (result.updated) {
      await reportValidateQueue.add(
        "validate",
        { reportId: payload.reportId },
        { jobId: jobKey("report-validate", payload.reportId, Date.now()) },
      );
    }

    return result;
  },
  { concurrency: 2 },
);

const reportPublishWorker = createWorker<ReportPublishPayload>(
  QUEUE_NAMES.REPORT_PUBLISH,
  async (job) => {
    const payload = reportPublishPayloadSchema.parse(job.data);
    return publishReportById(db, payload.reportId, { trigger: payload.trigger });
  },
  { concurrency: 2 },
);

const reportCorrectWorker = createWorker<ReportCorrectPayload>(
  QUEUE_NAMES.REPORT_CORRECT,
  async (job) => {
    const payload = reportCorrectPayloadSchema.parse(job.data);
    return correctReportById(db, {
      reportId: payload.reportId,
      editedBy: payload.editedBy,
      correctionReason: payload.correctionReason,
      title: payload.title,
      summary: payload.summary,
      body: payload.body,
    });
  },
  { concurrency: 1 },
);

const reportRecheckWorker = createWorker<ReportJobPayload>(
  QUEUE_NAMES.REPORT_RECHECK,
  async (job) => {
    const payload = reportJobPayloadSchema.parse(job.data);
    return recheckReportById(db, payload.reportId, { aiProvider });
  },
  { concurrency: 2 },
);

/**
 * The quota gate. Report generation and updates are the only steps with no deterministic
 * fallback, so they are the only ones paused when the key pool runs dry — everything upstream
 * keeps collecting, classifying and evaluating, and everything downstream keeps validating and
 * publishing what is already written.
 */
const keyWatch = geminiKeyPool
  ? new AiKeyWatch({
      pool: geminiKeyPool,
      gated: [
        ["report.generate", reportGenerateWorker],
        ["report.update", reportUpdateWorker],
      ],
    })
  : null;

const workers = [
  ["source.collect", collectWorker],
  ["news.normalize", normalizeWorker],
  ["news.deduplicate", deduplicateWorker],
  ["news.classify", classifyWorker],
  ["story.match", storyMatchWorker],
  ["story.evaluate_evidence", storyEvidenceWorker],
  ["report.generate", reportGenerateWorker],
  ["report.validate", reportValidateWorker],
  ["report.update", reportUpdateWorker],
  ["report.recheck", reportRecheckWorker],
  ["report.publish", reportPublishWorker],
  ["report.correct", reportCorrectWorker],
] as const;

for (const [name, worker] of workers) {
  worker.on("failed", (job, err) => {
    console.error(
      JSON.stringify({
        level: "error",
        service: "worker",
        queue: name,
        jobId: job?.id,
        msg: err.message,
      }),
    );
  });
}

async function scheduleSweep() {
  const dueSources = await findDueSources(db);
  for (const source of dueSources) {
    const bucket = Math.floor(Date.now() / (source.collectionIntervalSeconds * 1000));
    await sourceCollectQueue.add(
      "collect",
      { sourceId: source.id, triggeredBy: "scheduler" },
      { jobId: jobKey("sched", source.id, bucket) },
    );
  }
}

/**
 * Fixtures are pulled on a slow loop, not through BullMQ: it is one idempotent upsert against
 * one external API, with no fan-out and nothing downstream waiting on it, so a queue hop would
 * add moving parts and buy nothing. The call is skipped entirely when no API key is set.
 */
const FIXTURE_SYNC_INTERVAL_MS = 60 * 60 * 1_000;

async function fixtureSweep() {
  const result = await syncFixtures(db);
  if (result.skipped) {
    return;
  }
  console.info(
    JSON.stringify({
      level: "info",
      service: "worker",
      job: "fixtures.sync",
      fetched: result.fetched,
      upserted: result.upserted,
      msg: "Fixture sync complete",
    }),
  );
}

const fixtureTimer = setInterval(() => {
  void fixtureSweep().catch((err) => {
    console.error(
      JSON.stringify({
        level: "error",
        service: "worker",
        job: "fixtures.sync",
        msg: err instanceof Error ? err.message : String(err),
      }),
    );
  });
}, FIXTURE_SYNC_INTERVAL_MS);

const schedulerTimer = setInterval(() => {
  void scheduleSweep().catch((err) => {
    console.error(
      JSON.stringify({
        level: "error",
        service: "worker",
        msg: err instanceof Error ? err.message : String(err),
      }),
    );
  });
}, 60_000);

console.info(
  JSON.stringify({
    level: "info",
    service: "worker",
    aiProvider: aiProvider ? aiProvider.modelName : "none (deterministic fallback)",
    aiKeys: geminiKeyPool ? geminiKeyPool.size : 0,
    msg: "Collection, classification, story, evidence, report, and publishing workers ready",
  }),
);

/**
 * Restore what the last run learned about each key before any job is picked up.
 *
 * Done before the first sync so a worker that restarts while its keys are spent starts out
 * paused, rather than spending its first minute discovering the same 429 three times over.
 */
async function startKeyWatch() {
  if (!geminiKeyPool || !keyWatch) {
    return;
  }
  try {
    geminiKeyPool.hydrate(await keyStateStore.load("gemini"));
    // Forget keys that are no longer configured, so the operations page shows the pool the
    // newsroom actually has rather than every key it has ever held.
    await pruneRemovedKeys(db, "gemini", geminiKeyPool.keyHashes);
  } catch (err) {
    console.warn(
      JSON.stringify({
        level: "warn",
        service: "worker",
        job: "ai.keys",
        msg: `Could not restore AI key quota state: ${err instanceof Error ? err.message : String(err)}`,
      }),
    );
  }

  const status = await keyWatch.sync();
  keyWatch.start();
  console.info(
    JSON.stringify({
      level: status.availableKeys === 0 ? "warn" : "info",
      service: "worker",
      job: "ai.keys",
      availableKeys: status.availableKeys,
      totalKeys: status.totalKeys,
      paused: status.paused,
      nextAvailableAt: status.nextAvailableAt?.toISOString() ?? null,
      msg: `AI key pool ready: ${status.availableKeys}/${status.totalKeys} key(s) with quota`,
    }),
  );
}

void startKeyWatch().catch((err) => {
  console.error(
    JSON.stringify({
      level: "error",
      service: "worker",
      job: "ai.keys",
      msg: err instanceof Error ? err.message : String(err),
    }),
  );
});

void scheduleSweep().catch(() => {
  // Logged on next sweep if Redis/Postgres is warming up.
});

void fixtureSweep().catch(() => {
  // Same: a cold start or a provider blip is retried on the next hourly sweep.
});

const shutdown = async () => {
  clearInterval(schedulerTimer);
  clearInterval(fixtureTimer);
  keyWatch?.stop();
  await Promise.all([
    ...workers.map(([, worker]) => worker.close()),
    sourceCollectQueue.close(),
    newsNormalizeQueue.close(),
    newsDeduplicateQueue.close(),
    newsClassifyQueue.close(),
    storyMatchQueue.close(),
    storyEvidenceQueue.close(),
    reportGenerateQueue.close(),
    reportValidateQueue.close(),
    reportUpdateQueue.close(),
    reportRecheckQueue.close(),
    reportPublishQueue.close(),
    reportCorrectQueue.close(),
  ]);
  await pgClient.end();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
