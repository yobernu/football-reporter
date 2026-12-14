import { describe, expect, it } from "vitest";
import {
  QUEUE_NAMES,
  getRedisConnection,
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
