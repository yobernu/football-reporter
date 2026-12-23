import { createAIProviderFromEnv } from "@football-reporter/ai";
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
import { recheckReportById, validateReportById } from "./jobs/validate-report";

const { db, client: pgClient } = createDb();
const providers = createDefaultSourceProviders(fetch, {
  allowLocalhost: process.env.NODE_ENV !== "production",
});
const aiProvider = createAIProviderFromEnv();

const sourceCollectQueue = createQueue<SourceCollectPayload>(QUEUE_NAMES.SOURCE_COLLECT);
const newsNormalizeQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_NORMALIZE);
const newsDeduplicateQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_DEDUPLICATE);
const newsClassifyQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_CLASSIFY);
const storyMatchQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.STORY_MATCH);
const storyEvidenceQueue = createQueue<StoryJobPayload>(QUEUE_NAMES.STORY_EVALUATE_EVIDENCE);
const reportGenerateQueue = createQueue<StoryJobPayload>(QUEUE_NAMES.REPORT_GENERATE);
const reportValidateQueue = createQueue<ReportJobPayload>(QUEUE_NAMES.REPORT_VALIDATE);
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

const workers = [
  ["source.collect", collectWorker],
  ["news.normalize", normalizeWorker],
  ["news.deduplicate", deduplicateWorker],
  ["news.classify", classifyWorker],
  ["story.match", storyMatchWorker],
  ["story.evaluate_evidence", storyEvidenceWorker],
  ["report.generate", reportGenerateWorker],
  ["report.validate", reportValidateWorker],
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
    msg: "Collection, classification, story, evidence, report, and publishing workers ready",
  }),
);

void scheduleSweep().catch(() => {
  // Logged on next sweep if Redis/Postgres is warming up.
});

const shutdown = async () => {
  clearInterval(schedulerTimer);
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
    reportRecheckQueue.close(),
    reportPublishQueue.close(),
    reportCorrectQueue.close(),
  ]);
  await pgClient.end();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
