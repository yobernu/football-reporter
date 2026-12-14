import { createDb } from "@football-reporter/database";
import { createDefaultSourceProviders } from "@football-reporter/news-sources";
import {
  QUEUE_NAMES,
  type NewsItemJobPayload,
  type SourceCollectPayload,
  createQueue,
  createWorker,
  newsItemJobPayloadSchema,
  sourceCollectPayloadSchema,
} from "@football-reporter/queue";
import { collectSourceOnce } from "./jobs/collect-source";
import { deduplicateNewsItemById } from "./jobs/deduplicate-news-item";
import { normalizeNewsItemById } from "./jobs/normalize-news-item";
import { findDueSources } from "./jobs/schedule-sources";

const { db, client: pgClient } = createDb();
const providers = createDefaultSourceProviders(fetch, {
  allowLocalhost: process.env.NODE_ENV !== "production",
});

const sourceCollectQueue = createQueue<SourceCollectPayload>(QUEUE_NAMES.SOURCE_COLLECT);
const newsNormalizeQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_NORMALIZE);
const newsDeduplicateQueue = createQueue<NewsItemJobPayload>(QUEUE_NAMES.NEWS_DEDUPLICATE);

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
    for (const newsItemId of result.createdNewsItemIds) {
      await newsNormalizeQueue.add(
        "normalize",
        { newsItemId },
        { jobId: `normalize:${newsItemId}` },
      );
    }
    return result;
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
      { jobId: `deduplicate:${item.id}` },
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
    return {
      newsItemId: item.id,
      isDuplicate: item.isDuplicate,
      status: item.processingStatus,
    };
  },
  { concurrency: 6 },
);

for (const [name, worker] of [
  ["source.collect", collectWorker],
  ["news.normalize", normalizeWorker],
  ["news.deduplicate", deduplicateWorker],
] as const) {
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
      { jobId: `sched:${source.id}:${bucket}` },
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
    msg: "Collection, normalization, and deduplication workers ready",
  }),
);

void scheduleSweep().catch(() => {
  // Logged on next sweep if Redis/Postgres is warming up.
});

const shutdown = async () => {
  clearInterval(schedulerTimer);
  await Promise.all([
    collectWorker.close(),
    normalizeWorker.close(),
    deduplicateWorker.close(),
    sourceCollectQueue.close(),
    newsNormalizeQueue.close(),
    newsDeduplicateQueue.close(),
  ]);
  await pgClient.end();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
