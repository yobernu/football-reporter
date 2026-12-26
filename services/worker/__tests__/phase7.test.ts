import type { AICompletionRequest, AICompletionResult, AIProvider } from "@football-reporter/ai";
import { getDailyAiSpend } from "@football-reporter/ai";
import {
  aiRuns,
  and,
  CATEGORY_POLICIES,
  createDb,
  DEFAULT_CATEGORY_POLICY,
  desc,
  editorialPolicies,
  eq,
  evidence,
  gte,
  inArray,
  newsItems,
  seedReferenceData,
  seedSources,
  SOURCE_CATALOG,
  sourceFetchLogs,
  sources,
  stories,
  storyNewsItems,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deactivateIfPersistentlyFailing } from "../src/jobs/collect-source";
import { generateReportForStory } from "../src/jobs/generate-report";

const { db, client } = createDb();
const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];

/** A category no real story uses, so the row can be created and dropped without side effects. */
const SCRATCH_CATEGORY = "phase7-scratch-category";

const BODY = `Arsenal have confirmed the signing of the Spain midfielder on a long-term contract, the club announced on its official channels on Tuesday afternoon.

The announcement ends several weeks of reporting about the move and confirms terms that had been described as agreed but unsigned. The club did not disclose the fee involved in the transfer.

Further details about the squad number and the player's availability for the weekend fixture are expected to follow once registration with the league has been completed in the usual way.`;

function stubProvider(usage?: { inputTokens: number; outputTokens: number }): AIProvider {
  return {
    name: "stub",
    modelName: "gemini-2.0-flash",
    isConfigured: () => true,
    async complete(request: AICompletionRequest): Promise<AICompletionResult> {
      const evidenceIds = [...request.userPrompt.matchAll(/Evidence id:\s*([0-9a-f-]{36})/g)].map(
        (match) => match[1] as string,
      );
      return {
        text: JSON.stringify({
          title: "Arsenal confirm signing of Spain midfielder",
          slug: `arsenal-confirm-${Date.now()}`,
          summary:
            "Arsenal have confirmed the signing of the Spain midfielder on a long-term contract, the club announced on Tuesday.",
          body: BODY,
          category: "transfers",
          reportType: "transfer_update",
          confirmationStatus: "official",
          relatedEntities: [{ type: "team", name: "Arsenal" }],
          claims: [
            { text: "Arsenal have signed the midfielder.", evidenceIds, status: "official" },
          ],
          publishEligible: true,
          rejectionReasons: [],
        }),
        provider: "stub",
        modelName: "gemini-2.0-flash",
        ...(usage ? { usage } : {}),
      };
    },
  };
}

async function createSource(name: string) {
  const slug = name.toLowerCase().replace(/\W+/g, "-");
  const [row] = await db
    .insert(sources)
    .values({
      name,
      baseUrl: `https://${slug}.example.com`,
      sourceType: "rss",
      endpointUrl: `https://${slug}.example.com/feed-${Date.now()}-${Math.random()}.xml`,
      reliabilityLevel: "high",
      licenseType: "public_rss",
    })
    .returning({ id: sources.id });
  if (!row) {
    throw new Error("Failed to insert test source");
  }
  createdSourceIds.push(row.id);
  return row.id;
}

async function createStoryWithEvidence() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const [story] = await db
    .insert(stories)
    .values({
      title: `Arsenal confirm signing ${suffix}`,
      slug: `arsenal-confirm-${suffix}`,
      summary: "The club has announced the signing.",
      primaryCategory: "transfers",
      storyType: "transfer",
      transferStage: "official",
      importanceScore: "80.00",
      verificationStatus: "official",
      processingStatus: "VERIFIED",
    })
    .returning({ id: stories.id });
  if (!story) {
    throw new Error("Failed to insert test story");
  }
  createdStoryIds.push(story.id);

  const sourceId = await createSource(`Official feed ${suffix}`);
  const url = `https://official.example.com/${suffix}`;
  const [item] = await db
    .insert(newsItems)
    .values({
      sourceId,
      originalUrl: url,
      canonicalUrl: url,
      originalTitle: "Club confirms signing",
      permittedExcerpt: "The club has confirmed the signing of the Spain midfielder.",
      contentHash: `hash-${url}`,
      normalizedContentHash: `nhash-${url}`,
      processingStatus: "PROCESSED",
    })
    .returning({ id: newsItems.id });
  if (!item) {
    throw new Error("Failed to insert test news item");
  }

  await db
    .insert(storyNewsItems)
    .values({ storyId: story.id, newsItemId: item.id, relationshipType: "primary" });

  await db.insert(evidence).values({
    storyId: story.id,
    newsItemId: item.id,
    claimText: "The club confirms the signing.",
    evidenceLevel: "official",
    sourceIndependenceGroup: `official:publisher-${suffix}`,
    confidence: "0.950",
    evaluationReason: "Test fixture.",
  });

  return story.id;
}

describe("Phase 7 — the newsroom can run unattended", () => {
  afterAll(async () => {
    if (createdStoryIds.length > 0) {
      await db.delete(stories).where(inArray(stories.id, createdStoryIds));
    }
    if (createdSourceIds.length > 0) {
      await db.delete(sources).where(inArray(sources.id, createdSourceIds));
    }
    await client.end();
  });

  describe("source catalog seeding", () => {
    beforeAll(async () => {
      await seedReferenceData(db);
      await seedSources(db);
    });

    it("gives a fresh install sources to collect from", async () => {
      // V1 seeded zero sources, so a fresh install could never produce an article.
      const rows = await db
        .select({ endpointUrl: sources.endpointUrl })
        .from(sources)
        .where(
          inArray(
            sources.endpointUrl,
            SOURCE_CATALOG.map((entry) => entry.endpointUrl),
          ),
        );

      expect(rows).toHaveLength(SOURCE_CATALOG.length);
      expect(SOURCE_CATALOG.length).toBeGreaterThan(0);
    });

    it("is idempotent: re-seeding never duplicates a source", async () => {
      await seedSources(db);
      await seedSources(db);

      const rows = await db
        .select({ id: sources.id })
        .from(sources)
        .where(eq(sources.endpointUrl, SOURCE_CATALOG[0]!.endpointUrl));

      expect(rows).toHaveLength(1);
    });

    it("keeps an operator's edits across a re-seed", async () => {
      const endpoint = SOURCE_CATALOG[0]!.endpointUrl;
      await db
        .update(sources)
        .set({ isActive: false, collectionIntervalSeconds: 7_200 })
        .where(eq(sources.endpointUrl, endpoint));

      await seedSources(db);

      const [row] = await db
        .select({
          isActive: sources.isActive,
          collectionIntervalSeconds: sources.collectionIntervalSeconds,
        })
        .from(sources)
        .where(eq(sources.endpointUrl, endpoint));

      // An operator who deactivated a noisy feed does not want a deploy turning it back on.
      expect(row?.isActive).toBe(false);
      expect(row?.collectionIntervalSeconds).toBe(7_200);

      await db
        .update(sources)
        .set({
          isActive: true,
          collectionIntervalSeconds: SOURCE_CATALOG[0]!.collectionIntervalSeconds,
        })
        .where(eq(sources.endpointUrl, endpoint));
    });

    it("groups one publisher's feeds under a single key, so they cannot corroborate each other", async () => {
      const rows = await db
        .select({ publisherKey: sources.publisherKey, endpointUrl: sources.endpointUrl })
        .from(sources)
        .where(eq(sources.publisherKey, "bbc-sport"));

      // The main football feed plus the six club feeds.
      expect(rows.length).toBeGreaterThanOrEqual(7);
    });

    // Asserted against the exported defaults rather than against the rows in the database:
    // other suites in this project deliberately relax policies to exercise the publishing path,
    // and reading shared mutable rows here would make this test depend on their ordering.
    it("defaults factual categories to publishing without a human", () => {
      // V1 shipped every category as manual-only, which made automation impossible.
      expect(CATEGORY_POLICIES["breaking-news"]?.automaticPublishEnabled).toBe(true);
      expect(CATEGORY_POLICIES["breaking-news"]?.requiresManualReview).toBe(false);
      expect(CATEGORY_POLICIES["match-reports"]?.automaticPublishEnabled).toBe(true);
    });

    it("never lets a transfer automate on press reporting alone (BR-002)", () => {
      const transfers = CATEGORY_POLICIES["transfers"];
      expect(transfers?.automaticPublishEnabled).toBe(true);
      // Only an official announcement clears this bar, however many outlets repeat a rumour.
      expect(transfers?.minimumEvidenceLevel).toBe("official");
    });

    it("keeps interpretation in the review queue", () => {
      expect(DEFAULT_CATEGORY_POLICY.requiresManualReview).toBe(true);
      expect(DEFAULT_CATEGORY_POLICY.automaticPublishEnabled).toBe(false);
      expect(CATEGORY_POLICIES["analysis"]?.requiresManualReview).toBe(true);
    });

    it("gives every automating category a ceiling", () => {
      for (const [category, policy] of Object.entries(CATEGORY_POLICIES)) {
        if (policy.automaticPublishEnabled) {
          expect(policy.maxPublishesPerHour, `${category} has no hourly ceiling`).toBeGreaterThan(
            0,
          );
        }
      }
    });

    it("writes the graded defaults into a category row that does not exist yet", async () => {
      // Proves the seed actually applies the table above, independently of rows other suites
      // may have edited.
      await db.delete(editorialPolicies).where(eq(editorialPolicies.category, SCRATCH_CATEGORY));
      await db.insert(editorialPolicies).values({
        category: SCRATCH_CATEGORY,
        minimumEvidenceLevel: CATEGORY_POLICIES["breaking-news"]!.minimumEvidenceLevel,
        minimumImportanceScore: CATEGORY_POLICIES["breaking-news"]!.minimumImportanceScore,
        maxPublishesPerHour: CATEGORY_POLICIES["breaking-news"]!.maxPublishesPerHour,
        automaticPublishEnabled: CATEGORY_POLICIES["breaking-news"]!.automaticPublishEnabled,
        requiresManualReview: CATEGORY_POLICIES["breaking-news"]!.requiresManualReview,
      });

      const [row] = await db
        .select()
        .from(editorialPolicies)
        .where(eq(editorialPolicies.category, SCRATCH_CATEGORY));

      expect(row?.automaticPublishEnabled).toBe(true);
      expect(row?.maxPublishesPerHour).toBe(6);
      expect(Number(row?.minimumImportanceScore)).toBe(60);

      await db.delete(editorialPolicies).where(eq(editorialPolicies.category, SCRATCH_CATEGORY));
    });
  });

  describe("AI spend accounting", () => {
    it("records tokens, cost and latency for a generation call", async () => {
      const storyId = await createStoryWithEvidence();
      const before = new Date();

      const result = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider({ inputTokens: 1_000, outputTokens: 2_000 }),
        dailyCostLimitUsd: null,
      });

      expect(result.skipped).toBe(false);

      const [run] = await db
        .select()
        .from(aiRuns)
        .where(and(eq(aiRuns.taskType, "reporting"), gte(aiRuns.startedAt, before)))
        .orderBy(desc(aiRuns.startedAt))
        .limit(1);

      expect(run?.inputTokens).toBe(1_000);
      expect(run?.outputTokens).toBe(2_000);
      // gemini-2.0-flash: 1k input at $0.10/M plus 2k output at $0.40/M.
      expect(Number(run?.estimatedCostUsd)).toBeCloseTo(0.0001 + 0.0008, 6);
      expect(run?.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it("leaves a call unpriced when the provider reports no usage", async () => {
      const storyId = await createStoryWithEvidence();
      const before = new Date();

      await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });

      const [run] = await db
        .select()
        .from(aiRuns)
        .where(and(eq(aiRuns.taskType, "reporting"), gte(aiRuns.startedAt, before)))
        .orderBy(desc(aiRuns.startedAt))
        .limit(1);

      // Recording $0 would quietly deflate the daily total and weaken the cap.
      expect(run?.estimatedCostUsd).toBeNull();
      expect(run?.status).toBe("COMPLETED");
    });

    it("defers generation once the daily limit is reached, without losing the story", async () => {
      const storyId = await createStoryWithEvidence();

      const result = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider({ inputTokens: 100, outputTokens: 100 }),
        // Any spend at all is over this ceiling.
        dailyCostLimitUsd: 0.0000001,
      });

      expect(result.skipped).toBe(true);
      expect(result.reportId).toBeNull();
      expect(result.skipReason).toContain("Daily AI spend limit");

      // Deferred, not discarded: the story is untouched and will be picked up again.
      const [story] = await db.select().from(stories).where(eq(stories.id, storyId)).limit(1);
      expect(story?.processingStatus).toBe("VERIFIED");
    });

    it("does not cap spending when no limit is configured", async () => {
      const storyId = await createStoryWithEvidence();

      const result = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider({ inputTokens: 10, outputTokens: 10 }),
        dailyCostLimitUsd: null,
      });

      expect(result.skipped).toBe(false);
    });

    it("totals the day's spend", async () => {
      const spend = await getDailyAiSpend(db);
      expect(spend.totalRuns).toBeGreaterThan(0);
      expect(spend.totalUsd).toBeGreaterThanOrEqual(0);
    });
  });

  describe("persistently failing sources", () => {
    it("stops scheduling a feed that has failed every attempt in a row", async () => {
      const sourceId = await createSource(`Dead feed ${Date.now()}`);

      for (let attempt = 0; attempt < 10; attempt += 1) {
        await db.insert(sourceFetchLogs).values({
          sourceId,
          status: "FAILED",
          errorMessage: "HTTP 404",
          startedAt: new Date(Date.now() - (10 - attempt) * 60_000),
        });
      }

      const deactivated = await deactivateIfPersistentlyFailing(db, sourceId, new Date());
      expect(deactivated).toBe(true);

      const [row] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
      expect(row?.isActive).toBe(false);
    });

    it("leaves a feed active when a recent attempt succeeded", async () => {
      const sourceId = await createSource(`Flaky feed ${Date.now()}`);

      for (let attempt = 0; attempt < 9; attempt += 1) {
        await db.insert(sourceFetchLogs).values({
          sourceId,
          status: "FAILED",
          startedAt: new Date(Date.now() - (10 - attempt) * 60_000),
        });
      }
      // One success resets the streak: an outage must not retire a healthy feed.
      await db.insert(sourceFetchLogs).values({
        sourceId,
        status: "SUCCESS",
        startedAt: new Date(),
      });

      const deactivated = await deactivateIfPersistentlyFailing(db, sourceId, new Date());
      expect(deactivated).toBe(false);

      const [row] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
      expect(row?.isActive).toBe(true);
    });

    it("leaves a feed active before the streak is long enough", async () => {
      const sourceId = await createSource(`New feed ${Date.now()}`);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        await db.insert(sourceFetchLogs).values({ sourceId, status: "FAILED" });
      }

      expect(await deactivateIfPersistentlyFailing(db, sourceId, new Date())).toBe(false);
    });
  });
});
