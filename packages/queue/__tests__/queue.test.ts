import { Queue } from "bullmq";
import { afterAll, describe, expect, it } from "vitest";
import {
  QUEUE_NAMES,
  createQueue,
  getRedisConnection,
  jobKey,
  newsItemJobPayloadSchema,
  sourceCollectPayloadSchema,
} from "../src";

describe("queue config and payload schemas", () => {
  it("parses Redis connection URLs cleanly", () => {
    expect(getRedisConnection("redis://localhost:6379")).toEqual({
      host: "localhost",
      port: 6379,
    });
    expect(getRedisConnection("redis://:secret@redis.internal:6380")).toEqual({
      host: "redis.internal",
      port: 6380,
      password: "secret",
    });
  });

  it("validates BullMQ job payloads", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(sourceCollectPayloadSchema.parse({ sourceId: id })).toEqual({
      sourceId: id,
      triggeredBy: "scheduler",
    });
    expect(newsItemJobPayloadSchema.parse({ newsItemId: id })).toEqual({
      newsItemId: id,
    });
    expect(QUEUE_NAMES.SOURCE_COLLECT).toBe("source-collect");
  });
});

describe("job keys", () => {
  const UUID = "11111111-1111-4111-8111-111111111111";

  it("joins parts without a colon", () => {
    expect(jobKey("normalize", UUID)).toBe(`normalize-${UUID}`);
    expect(jobKey("sched", UUID, 1997790)).toBe(`sched-${UUID}-1997790`);
  });

  it("refuses a part that would reintroduce a colon", () => {
    expect(() => jobKey("normalize", `a:b`)).toThrow(/must not contain/);
    expect(() => jobKey("normalize", "")).toThrow(/must not be empty/);
  });

  /*
   * The rule this guards lives inside BullMQ's `queue.add`, not in any type: it rejects a
   * custom id containing a colon unless the id splits into exactly three parts. Asserting
   * the string shape would not catch a regression, so this enqueues for real against the
   * queues the pipeline actually uses. Every hop downstream of collection was silently
   * failing this check, because nothing had ever put a job on a queue in a test.
   */
  const queues: Queue[] = [];
  afterAll(async () => {
    for (const queue of queues) {
      await queue.obliterate({ force: true });
      await queue.close();
    }
  });

  it("produces ids BullMQ accepts on every pipeline queue", async () => {
    const hops = [
      [QUEUE_NAMES.NEWS_NORMALIZE, jobKey("normalize", UUID)],
      [QUEUE_NAMES.NEWS_DEDUPLICATE, jobKey("deduplicate", UUID)],
      [QUEUE_NAMES.NEWS_CLASSIFY, jobKey("classify", UUID)],
      [QUEUE_NAMES.STORY_MATCH, jobKey("story-match", UUID)],
      [QUEUE_NAMES.STORY_EVALUATE_EVIDENCE, jobKey("story-evidence", UUID, 1)],
      [QUEUE_NAMES.REPORT_GENERATE, jobKey("report-generate", UUID)],
      [QUEUE_NAMES.REPORT_VALIDATE, jobKey("report-validate", UUID)],
      [QUEUE_NAMES.REPORT_PUBLISH, jobKey("report-publish", UUID)],
      [QUEUE_NAMES.REPORT_CORRECT, jobKey("report-correct", UUID, 1)],
      [QUEUE_NAMES.SOURCE_COLLECT, jobKey("collect", UUID, 1)],
    ] as const;

    for (const [name, id] of hops) {
      const queue = createQueue<{ probe: true }>(`test-${name}`);
      queues.push(queue as Queue);
      const job = await queue.add("probe", { probe: true }, { jobId: id });
      expect(job.id, `${name} rejected ${id}`).toBe(id);
    }
  });
});
