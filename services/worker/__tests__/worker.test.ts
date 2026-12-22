import { createDb, eq, newsItems, sourceFetchLogs, sources } from "@football-reporter/database";
import { RssSourceProvider } from "@football-reporter/news-sources";
import { afterAll, describe, expect, it } from "vitest";
import { collectSourceOnce } from "../src/jobs/collect-source";
import { deduplicateNewsItemById } from "../src/jobs/deduplicate-news-item";
import { normalizeNewsItemById } from "../src/jobs/normalize-news-item";

const { db, client } = createDb();
const createdSourceIds: string[] = [];

describe("Worker collection, normalization, deduplication, and failure isolation", () => {
  afterAll(async () => {
    for (const sourceId of createdSourceIds) {
      await db.delete(sources).where(eq(sources.id, sourceId));
    }
    await client.end();
  });

  it("collects RSS items without duplicates and flags cross-source duplicates", async () => {
    const suffix = Date.now();
    const [sourceA] = await db
      .insert(sources)
      .values({
        name: `Mock Feed A ${suffix}`,
        baseUrl: "https://feed-a.example.com",
        sourceType: "rss",
        endpointUrl: `https://feed-a.example.com/rss-${suffix}.xml`,
        reliabilityLevel: "high",
        licenseType: "public_rss",
      })
      .returning();
    const [sourceB] = await db
      .insert(sources)
      .values({
        name: `Mock Feed B ${suffix}`,
        baseUrl: "https://feed-b.example.com",
        sourceType: "rss",
        endpointUrl: `https://feed-b.example.com/rss-${suffix}.xml`,
        reliabilityLevel: "medium",
        licenseType: "public_rss",
      })
      .returning();

    if (!sourceA || !sourceB) {
      throw new Error("Failed to insert test sources");
    }
    createdSourceIds.push(sourceA.id, sourceB.id);

    const sharedTitle = `Liverpool announce training update ${suffix}`;
    const sharedExcerpt = "First team squad returned to Kirkby ahead of Saturday match.";

    const mockFetch = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      if (url.includes("feed-a")) {
        return new Response(
          `<rss version="2.0"><channel><item>
            <title>${sharedTitle}</title>
            <link>https://feed-a.example.com/articles/${suffix}?utm_source=rss</link>
            <guid>a-${suffix}</guid>
            <description>${sharedExcerpt}</description>
            <pubDate>Mon, 14 Dec 2026 09:00:00 GMT</pubDate>
          </item></channel></rss>`,
          { status: 200 },
        );
      }
      return new Response(
        `<rss version="2.0"><channel><item>
          <title>${sharedTitle}</title>
          <link>https://feed-b.example.com/articles/${suffix}</link>
          <guid>b-${suffix}</guid>
          <description>${sharedExcerpt}</description>
          <pubDate>Mon, 14 Dec 2026 09:15:00 GMT</pubDate>
        </item></channel></rss>`,
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const providers = [new RssSourceProvider(mockFetch)];

    // First collect from source A
    const firstA = await collectSourceOnce(db, providers, sourceA.id);
    expect(firstA.itemsFound).toBe(1);
    expect(firstA.itemsCreated).toBe(1);
    const itemAId = firstA.createdNewsItemIds[0]!;

    // Re-collecting source A creates zero duplicates
    const secondA = await collectSourceOnce(db, providers, sourceA.id);
    expect(secondA.itemsFound).toBe(1);
    expect(secondA.itemsCreated).toBe(0);

    // Normalize & deduplicate item A (primary). Unique items stay NORMALIZED so that
    // classification can pick them up; only duplicates are terminal at this stage.
    await normalizeNewsItemById(db, itemAId);
    const dedupA = await deduplicateNewsItemById(db, itemAId);
    expect(dedupA.isDuplicate).toBe(false);
    expect(dedupA.processingStatus).toBe("NORMALIZED");

    // Collect from source B with identical content hash -> flagged as cross-source duplicate
    const firstB = await collectSourceOnce(db, providers, sourceB.id);
    expect(firstB.itemsCreated).toBe(1);
    const itemBId = firstB.createdNewsItemIds[0]!;
    await normalizeNewsItemById(db, itemBId);
    const dedupB = await deduplicateNewsItemById(db, itemBId);
    expect(dedupB.isDuplicate).toBe(true);
    expect(dedupB.duplicateOfNewsItemId).toBe(itemAId);
    expect(dedupB.processingStatus).toBe("PROCESSED");

    const storedItems = await db.select().from(newsItems).where(eq(newsItems.sourceId, sourceA.id));
    expect(storedItems).toHaveLength(1);
  });

  it("isolates failing sources and records failure logs (Flow D)", async () => {
    const suffix = Date.now();
    const [failingSource] = await db
      .insert(sources)
      .values({
        name: `Failing Feed ${suffix}`,
        baseUrl: "https://fail.example.com",
        sourceType: "rss",
        endpointUrl: `https://fail.example.com/rss-${suffix}.xml`,
        reliabilityLevel: "low",
        licenseType: "public_rss",
      })
      .returning();

    if (!failingSource) {
      throw new Error("Failed to insert failing test source");
    }
    createdSourceIds.push(failingSource.id);

    const mockFetch = (async () =>
      new Response("Service Unavailable", { status: 503 })) as unknown as typeof fetch;

    const providers = [new RssSourceProvider(mockFetch)];
    await expect(collectSourceOnce(db, providers, failingSource.id)).rejects.toThrow("HTTP 503");

    const logs = await db
      .select()
      .from(sourceFetchLogs)
      .where(eq(sourceFetchLogs.sourceId, failingSource.id));
    expect(logs).toHaveLength(1);
    expect(logs[0]?.status).toBe("FAILED");
    expect(logs[0]?.errorMessage).toContain("503");
  });
});
