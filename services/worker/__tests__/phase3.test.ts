import type { AICompletionRequest, AICompletionResult, AIProvider } from "@football-reporter/ai";
import {
  aiRuns,
  createDb,
  eq,
  evidence,
  inArray,
  newsItemEntities,
  newsItems,
  seedReferenceData,
  sources,
  stories,
  storyNewsItems,
  teams,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { classifyNewsItemById } from "../src/jobs/classify-news-item";
import { deduplicateNewsItemById } from "../src/jobs/deduplicate-news-item";
import { evaluateStoryEvidence } from "../src/jobs/evaluate-story-evidence";
import { matchNewsItemToStory } from "../src/jobs/match-story";
import { normalizeNewsItemById } from "../src/jobs/normalize-news-item";

const { db, client } = createDb();
const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];

interface SeedItem {
  sourceId: string;
  title: string;
  excerpt: string;
  url: string;
  publishedAt: Date;
}

async function insertCollectedItem(item: SeedItem): Promise<string> {
  const [row] = await db
    .insert(newsItems)
    .values({
      sourceId: item.sourceId,
      externalId: item.url,
      originalUrl: item.url,
      canonicalUrl: item.url,
      originalTitle: item.title,
      description: item.excerpt,
      permittedExcerpt: item.excerpt,
      publishedAt: item.publishedAt,
      contentHash: `hash-${item.url}`,
      normalizedContentHash: `nhash-${item.url}`,
      processingStatus: "COLLECTED",
    })
    .returning({ id: newsItems.id });

  if (!row) {
    throw new Error("Failed to insert test news item");
  }
  return row.id;
}

async function createSource(name: string, reliability: string, sourceType = "rss") {
  const [row] = await db
    .insert(sources)
    .values({
      name,
      baseUrl: `https://${name.toLowerCase().replace(/\W+/g, "-")}.example.com`,
      sourceType,
      endpointUrl: `https://${name.toLowerCase().replace(/\W+/g, "-")}.example.com/feed-${Date.now()}-${Math.random()}.xml`,
      reliabilityLevel: reliability,
      licenseType: "public_rss",
    })
    .returning({ id: sources.id });

  if (!row) {
    throw new Error("Failed to insert test source");
  }
  createdSourceIds.push(row.id);
  return row.id;
}

/** Stub provider that answers classification and verification calls deterministically. */
function createStubAiProvider(options: {
  outletFor: (title: string) => string | null;
  fabricateClaim?: boolean;
}): AIProvider {
  return {
    name: "stub",
    modelName: "stub-model",
    isConfigured: () => true,
    async complete(request: AICompletionRequest): Promise<AICompletionResult> {
      if (request.task === "classification") {
        const titleLine = /Title:\s*(.+)/.exec(request.userPrompt)?.[1] ?? "";
        const club = /chelsea/i.test(titleLine) ? "Chelsea" : "Arsenal";
        return {
          text: JSON.stringify({
            category: "transfers",
            confidence: 0.85,
            isUncertain: false,
            storyType: "transfer",
            transferStage: "agreement",
            importanceHint: 0.7,
            entities: {
              clubs: [club],
              players: ["Martin Zubimendi"],
              managers: [],
              competitions: ["Premier League"],
            },
            attributedOutlet: options.outletFor(titleLine),
            reasoning: "Stubbed classification.",
          }),
          provider: "stub",
          modelName: "stub-model",
        };
      }

      const blocks = [
        ...request.userPrompt.matchAll(
          /News item id:\s*([0-9a-f-]{36})\s*\(outlet:\s*([^)]+)\)\n([^\n]*)/g,
        ),
      ];

      const claims = blocks.map((block) => ({
        newsItemId: block[1],
        claimText: "Arsenal have agreed a deal to sign Martin Zubimendi.",
        evidenceLevel: "strong",
        confidence: 0.8,
        attributedOutlet: options.outletFor(block[3] ?? ""),
        isOfficialAnnouncement: false,
        reason: "First-hand reporting with named sourcing.",
      }));

      if (options.fabricateClaim) {
        claims.push({
          newsItemId: "99999999-9999-4999-8999-999999999999",
          claimText: "A claim about a news item that does not belong to this story.",
          evidenceLevel: "official",
          confidence: 0.99,
          attributedOutlet: null,
          isOfficialAnnouncement: true,
          reason: "Fabricated reference.",
        });
      }

      return {
        text: JSON.stringify({ claims, conflicts: [], overallReason: "Stubbed analysis." }),
        provider: "stub",
        modelName: "stub-model",
      };
    },
  };
}

async function runPipeline(newsItemId: string, aiProvider: AIProvider | null) {
  await normalizeNewsItemById(db, newsItemId);
  await deduplicateNewsItemById(db, newsItemId);
  await classifyNewsItemById(db, newsItemId, { aiProvider });
  const matched = await matchNewsItemToStory(db, newsItemId);
  if (matched.storyId && !createdStoryIds.includes(matched.storyId)) {
    createdStoryIds.push(matched.storyId);
  }
  return matched;
}

describe("Phase 3 — classification, story grouping, and evidence verification", () => {
  beforeAll(async () => {
    await seedReferenceData(db);
  });

  afterAll(async () => {
    if (createdStoryIds.length > 0) {
      await db.delete(stories).where(inArray(stories.id, createdStoryIds));
    }
    for (const sourceId of createdSourceIds) {
      await db.delete(sources).where(eq(sources.id, sourceId));
    }
    await client.end();
  });

  it("consolidates multiple outlets covering one event into a single story (Flow C)", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const publishedAt = new Date();

    const bbcId = await createSource(`BBC Sport ${suffix}`, "high");
    const guardianId = await createSource(`Guardian ${suffix}`, "high");
    const aggregatorId = await createSource(`Aggregator ${suffix}`, "medium");

    const aiProvider = createStubAiProvider({
      // Both the aggregator items credit Sky Sports, so they are one original report.
      outletFor: (text) => (text.toLowerCase().includes("sky sports") ? "Sky Sports" : null),
      fabricateClaim: true,
    });

    const itemA = await insertCollectedItem({
      sourceId: bbcId,
      title: "Arsenal agree deal to sign Martin Zubimendi from Real Sociedad",
      excerpt: "Arsenal have agreed a fee with Real Sociedad for the midfielder.",
      url: `https://bbc.example.com/sport/${suffix}-a`,
      publishedAt,
    });
    const itemB = await insertCollectedItem({
      sourceId: guardianId,
      title: "Arsenal agree deal for Martin Zubimendi as Real Sociedad accept bid",
      excerpt: "The Gunners have agreed terms with Real Sociedad over the Spain midfielder.",
      url: `https://guardian.example.com/football/${suffix}-b`,
      publishedAt,
    });
    const itemC = await insertCollectedItem({
      sourceId: aggregatorId,
      title: "Arsenal agree deal to sign Martin Zubimendi, according to Sky Sports",
      excerpt: "Sky Sports report that Arsenal have agreed a deal for Martin Zubimendi.",
      url: `https://aggregator.example.com/news/${suffix}-c`,
      publishedAt,
    });

    const resultA = await runPipeline(itemA, aiProvider);
    const resultB = await runPipeline(itemB, aiProvider);
    const resultC = await runPipeline(itemC, aiProvider);

    expect(resultA.created).toBe(true);
    expect(resultB.created).toBe(false);
    expect(resultC.created).toBe(false);
    expect(resultB.storyId).toBe(resultA.storyId);
    expect(resultC.storyId).toBe(resultA.storyId);

    const storyId = resultA.storyId as string;

    const links = await db.select().from(storyNewsItems).where(eq(storyNewsItems.storyId, storyId));
    expect(links).toHaveLength(3);

    // Deterministic alias matching must have tagged Arsenal, not an AI-invented identifier.
    const entities = await db
      .select({ entityId: newsItemEntities.entityId })
      .from(newsItemEntities)
      .where(eq(newsItemEntities.newsItemId, itemA));
    const [arsenal] = await db.select().from(teams).where(eq(teams.slug, "arsenal")).limit(1);
    expect(entities.map((row) => row.entityId)).toContain(arsenal?.id);

    const evaluation = await evaluateStoryEvidence(db, storyId, { aiProvider });

    // The fabricated evidence reference is rejected, never stored.
    expect(evaluation.rejectedClaimCount).toBe(1);
    expect(evaluation.evidenceCount).toBe(3);

    const evidenceRows = await db.select().from(evidence).where(eq(evidence.storyId, storyId));
    expect(evidenceRows).toHaveLength(3);
    expect(
      evidenceRows.every((row) => row.newsItemId !== "99999999-9999-4999-8999-999999999999"),
    ).toBe(true);

    // BBC and Guardian report first-hand; the aggregator credits Sky Sports.
    expect(evaluation.verification.independentSourceCount).toBe(3);
    expect(evaluation.verification.verificationStatus).toBe("strong");
    expect(evaluation.storyStatus).toBe("VERIFIED");

    const [storyRow] = await db.select().from(stories).where(eq(stories.id, storyId)).limit(1);
    expect(storyRow?.verificationStatus).toBe("strong");
    expect(Number(storyRow?.importanceScore)).toBeGreaterThan(0);

    const processed = await db
      .select({ status: newsItems.processingStatus })
      .from(newsItems)
      .where(inArray(newsItems.id, [itemA, itemB, itemC]));
    expect(processed.every((row) => row.status === "PROCESSED")).toBe(true);

    const runs = await db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.inputReference, `story:${storyId}`));
    expect(runs).toHaveLength(1);
    expect(runs[0]?.status).toBe("COMPLETED");
    expect(runs[0]?.promptVersion).toBe("v1");
  });

  it("does not let syndicated rewrites of one report count as corroboration (BR-003)", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const publishedAt = new Date();

    const outletA = await createSource(`Rewriter A ${suffix}`, "high");
    const outletB = await createSource(`Rewriter B ${suffix}`, "high");
    const outletC = await createSource(`Rewriter C ${suffix}`, "high");

    // Every outlet credits the same original report.
    const aiProvider = createStubAiProvider({ outletFor: () => "Sky Sports" });

    const ids = await Promise.all([
      insertCollectedItem({
        sourceId: outletA,
        title: "Chelsea open talks over Victor Osimhen transfer",
        excerpt: "Chelsea have opened discussions with Napoli over the striker.",
        url: `https://rewriter-a.example.com/${suffix}`,
        publishedAt,
      }),
      insertCollectedItem({
        sourceId: outletB,
        title: "Chelsea open talks over Victor Osimhen move",
        excerpt: "The Blues are in discussions with Napoli about the striker.",
        url: `https://rewriter-b.example.com/${suffix}`,
        publishedAt,
      }),
      insertCollectedItem({
        sourceId: outletC,
        title: "Chelsea open talks over Victor Osimhen deal",
        excerpt: "Discussions are under way between Chelsea and Napoli.",
        url: `https://rewriter-c.example.com/${suffix}`,
        publishedAt,
      }),
    ]);

    let storyId = "";
    for (const id of ids) {
      const matched = await runPipeline(id, aiProvider);
      storyId = matched.storyId as string;
    }

    const evaluation = await evaluateStoryEvidence(db, storyId, { aiProvider });

    expect(evaluation.evidenceCount).toBe(3);
    expect(evaluation.verification.independentSourceCount).toBe(1);
    expect(evaluation.verification.verificationStatus).toBe("moderate");
    expect(evaluation.verification.autoPublishEligible).toBe(false);
    expect(evaluation.storyStatus).toBe("NEEDS_REVIEW");
  });

  it("classifies and evaluates without any AI provider configured", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const sourceId = await createSource(`Offline Feed ${suffix}`, "medium");

    const itemId = await insertCollectedItem({
      sourceId,
      title: "Liverpool confirm hamstring injury keeps midfielder sidelined",
      excerpt: "Liverpool say the midfielder will be assessed again next week.",
      url: `https://offline.example.com/${suffix}`,
      publishedAt: new Date(),
    });

    await normalizeNewsItemById(db, itemId);
    await deduplicateNewsItemById(db, itemId);
    const classified = await classifyNewsItemById(db, itemId, { aiProvider: null });

    expect(classified.skipped).toBe(false);
    expect(classified.classification?.classifiedBy).toBe("deterministic");
    expect(classified.classification?.category).toBe("injuries-and-suspensions");
    expect(classified.classification?.teamIds).toHaveLength(1);

    const matched = await matchNewsItemToStory(db, itemId);
    createdStoryIds.push(matched.storyId as string);

    const evaluation = await evaluateStoryEvidence(db, matched.storyId as string, {
      aiProvider: null,
    });

    expect(evaluation.analyzedBy).toBe("deterministic");
    // A single medium-reliability outlet is never enough to auto-publish.
    expect(evaluation.verification.autoPublishEligible).toBe(false);
    expect(evaluation.storyStatus).toBe("NEEDS_REVIEW");
  });

  it("is idempotent when the pipeline is replayed for the same item", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const sourceId = await createSource(`Replay Feed ${suffix}`, "high");

    const itemId = await insertCollectedItem({
      sourceId,
      title: "Tottenham announce new contract for academy defender",
      excerpt: "Spurs have tied the defender down to a longer deal.",
      url: `https://replay.example.com/${suffix}`,
      publishedAt: new Date(),
    });

    await runPipeline(itemId, null);
    const firstStory = await matchNewsItemToStory(db, itemId);
    const replayedStory = await matchNewsItemToStory(db, itemId);

    expect(replayedStory.skipped).toBe(true);
    expect(replayedStory.storyId).toBe(firstStory.storyId);

    const storyId = firstStory.storyId as string;
    const first = await evaluateStoryEvidence(db, storyId, { aiProvider: null });
    const second = await evaluateStoryEvidence(db, storyId, { aiProvider: null });

    expect(second.evidenceCount).toBe(first.evidenceCount);
    const evidenceRows = await db.select().from(evidence).where(eq(evidence.storyId, storyId));
    expect(evidenceRows).toHaveLength(first.evidenceCount);
  });
});
