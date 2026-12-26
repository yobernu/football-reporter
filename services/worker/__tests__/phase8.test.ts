import type { AICompletionRequest, AICompletionResult, AIProvider } from "@football-reporter/ai";
import {
  createDb,
  editorialPolicies,
  eq,
  evidence,
  inArray,
  newsItems,
  publications,
  reportRevisions,
  reportSources,
  reports,
  seedReferenceData,
  sources,
  stories,
  storyNewsItems,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateReportForStory, hasStoryDevelopedSince } from "../src/jobs/generate-report";
import { matchNewsItemToStory } from "../src/jobs/match-story";
import { publishReportById } from "../src/jobs/publish-report";
import { updateReportFromEvidence } from "../src/jobs/update-report";

const { db, client } = createDb();
const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];

const FIRST_BODY = `Brentford are reported to be in discussions with a Danish club about a move for their young central defender, according to reporting from one outlet on Monday.

Neither club has commented publicly and no agreement has been announced. The discussions are described as ongoing rather than concluded, and the figures involved have not been reported.

Any move would still require the clubs to agree a structure for the payment, which would normally take several more days to resolve, and readers should treat the reported timeline with caution for now.`;

const UPDATED_BODY = `Brentford have confirmed the signing of the Danish central defender on a four-year contract, the club announced on its official channels on Wednesday evening.

The announcement ends several days of reporting about the move and confirms terms that had previously been described as under discussion rather than agreed. The clubs did not disclose the fee.

The defender is expected to be registered in time for the weekend fixture, and the club said further details about his squad number would follow in the usual way once the paperwork is complete.`;

/**
 * Headlines sharing few content words.
 *
 * Duplicate detection compares a draft against everything published in the last 72 hours across
 * all stories, so fixtures reusing one headline are refused as duplicates of each other — which
 * is the check doing its job.
 */
const HEADLINES = [
  "Brentford in discussions over Danish central defender",
  "Fulham weigh a January approach for Serbian winger",
  "Wolves consider recalling their loaned Portuguese striker",
  "Crystal Palace open negotiations with Swiss full-back",
  "Bournemouth monitor an Austrian holding midfielder",
  "Nottingham Forest table an offer for Greek goalkeeper",
  "Sunderland hold talks about a Nigerian forward",
  "Burnley track a Finnish centre-half for the summer",
];

let headlineCursor = 0;

function nextHeadline(): string {
  const headline = HEADLINES[headlineCursor % HEADLINES.length] as string;
  const cycle = Math.floor(headlineCursor / HEADLINES.length);
  headlineCursor += 1;
  return cycle === 0 ? headline : `${headline} during window ${cycle + 1}`;
}

interface StubOptions {
  body?: string;
  title?: string;
  confirmationStatus?: string;
  /** Produce a draft that cannot pass validation, to prove a live article is protected. */
  invalid?: boolean;
}

function stubProvider(options: StubOptions = {}): AIProvider {
  return {
    name: "stub",
    modelName: "gemini-2.0-flash",
    isConfigured: () => true,
    async complete(request: AICompletionRequest): Promise<AICompletionResult> {
      if (request.task === "editorial-review") {
        return {
          text: JSON.stringify({
            pass: true,
            misleadingHeadline: false,
            attributionOk: true,
            copiedFromSource: false,
            issues: [],
            reason: "Stubbed review.",
          }),
          provider: "stub",
          modelName: "gemini-2.0-flash",
        };
      }

      const evidenceIds = options.invalid
        ? // A fabricated citation: the strongest possible reason to refuse a rewrite.
          ["00000000-0000-4000-8000-000000000000"]
        : [...request.userPrompt.matchAll(/Evidence id:\s*([0-9a-f-]{36})/g)].map(
            (match) => match[1] as string,
          );

      return {
        text: JSON.stringify({
          title: options.title ?? nextHeadline(),
          slug: `brentford-danish-defender-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          summary:
            options.body === UPDATED_BODY
              ? "Brentford have confirmed the signing of the Danish central defender on a four-year contract, the club announced on Wednesday."
              : "Brentford are reported to be in discussions with a Danish club about a move for their young central defender.",
          body: options.body ?? FIRST_BODY,
          category: "transfers",
          reportType: "transfer_update",
          confirmationStatus: options.confirmationStatus ?? "attributed_report",
          relatedEntities: [{ type: "team", name: "Brentford" }],
          claims: [
            {
              text: "Brentford are moving for the Danish defender.",
              evidenceIds,
              status: options.confirmationStatus ?? "attributed_report",
            },
          ],
          publishEligible: true,
          rejectionReasons: [],
        }),
        provider: "stub",
        modelName: "gemini-2.0-flash",
        usage: { inputTokens: 500, outputTokens: 900 },
      };
    },
  };
}

async function createSource(name: string, reliability = "high", publisherKey?: string) {
  const slug = name.toLowerCase().replace(/\W+/g, "-");
  const [row] = await db
    .insert(sources)
    .values({
      name,
      baseUrl: `https://${slug}.example.com`,
      sourceType: "rss",
      endpointUrl: `https://${slug}.example.com/feed-${Date.now()}-${Math.random()}.xml`,
      reliabilityLevel: reliability,
      licenseType: "public_rss",
      ...(publisherKey ? { publisherKey } : {}),
    })
    .returning({ id: sources.id });
  if (!row) {
    throw new Error("Failed to insert test source");
  }
  createdSourceIds.push(row.id);
  return row.id;
}

async function createStory(suffix: string, overrides: Record<string, unknown> = {}) {
  const [story] = await db
    .insert(stories)
    .values({
      title: `Brentford move for Danish defender ${suffix}`,
      slug: `brentford-danish-defender-${suffix}`,
      summary: "Reported discussions between the clubs.",
      primaryCategory: "transfers",
      storyType: "transfer",
      transferStage: "negotiations",
      importanceScore: "80.00",
      verificationStatus: "moderate",
      processingStatus: "VERIFIED",
      ...overrides,
    })
    .returning({ id: stories.id });
  if (!story) {
    throw new Error("Failed to insert test story");
  }
  createdStoryIds.push(story.id);
  return story.id;
}

/** Attaches one outlet's coverage to a story, as the evidence evaluation would leave it. */
async function addEvidence(
  storyId: string,
  options: { outlet: string; group: string; level: string; publisherKey?: string },
) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const sourceId = await createSource(
    `${options.outlet} ${suffix}`,
    options.level === "official" ? "official" : "high",
    options.publisherKey,
  );
  const url = `https://${options.outlet.toLowerCase().replace(/\W+/g, "-")}.example.com/${suffix}`;

  const [item] = await db
    .insert(newsItems)
    .values({
      sourceId,
      originalUrl: url,
      canonicalUrl: url,
      originalTitle: `${options.outlet} on the Brentford defender move`,
      permittedExcerpt: `${options.outlet} understands the clubs are progressing a deal for the Danish defender.`,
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
    .values({ storyId, newsItemId: item.id, relationshipType: "supporting" });

  const [row] = await db
    .insert(evidence)
    .values({
      storyId,
      newsItemId: item.id,
      claimText: `${options.outlet} reports the clubs are progressing the deal.`,
      evidenceLevel: options.level,
      sourceIndependenceGroup: options.group,
      confidence: "0.850",
      evaluationReason: "Test fixture.",
    })
    .returning({ id: evidence.id });

  return { evidenceId: row?.id as string, newsItemId: item.id };
}

describe("Phase 8 — a story that develops updates its article instead of duplicating it", () => {
  beforeAll(async () => {
    await seedReferenceData(db);
    await db
      .update(editorialPolicies)
      .set({
        requiresManualReview: false,
        automaticPublishEnabled: true,
        minimumEvidenceLevel: "strong",
        globalKillSwitch: false,
        maxPublishesPerHour: null,
        minimumImportanceScore: "0.00",
      })
      .where(eq(editorialPolicies.category, "transfers"));
  });

  afterAll(async () => {
    await db
      .update(editorialPolicies)
      .set({
        requiresManualReview: true,
        automaticPublishEnabled: false,
        minimumEvidenceLevel: "official",
      })
      .where(eq(editorialPolicies.category, "transfers"));

    if (createdStoryIds.length > 0) {
      await db.delete(stories).where(inArray(stories.id, createdStoryIds));
    }
    if (createdSourceIds.length > 0) {
      await db.delete(sources).where(inArray(sources.id, createdSourceIds));
    }
    await client.end();
  });

  describe("detecting that a story has moved", () => {
    it("does not call a story developed when the same outlet repeats itself", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix);
      await addEvidence(storyId, { outlet: "Outlet A", group: "origin:outlet a", level: "strong" });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });
      expect(created.reportId).toBeTruthy();

      // A second item from the same origin adds no corroboration.
      await addEvidence(storyId, { outlet: "Outlet A", group: "origin:outlet a", level: "strong" });

      const development = await hasStoryDevelopedSince(db, storyId, created.reportId as string);
      expect(development.developed).toBe(false);
    });

    it("calls a story developed when a new independent outlet corroborates it", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix);
      await addEvidence(storyId, { outlet: "Outlet B", group: "origin:outlet b", level: "strong" });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });

      await addEvidence(storyId, { outlet: "Outlet C", group: "origin:outlet c", level: "strong" });

      const development = await hasStoryDevelopedSince(db, storyId, created.reportId as string);
      expect(development.developed).toBe(true);
      expect(development.reason).toContain("independent source");
    });

    it("calls a story developed when a rumour becomes an official announcement", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix);
      await addEvidence(storyId, {
        outlet: "Outlet D",
        group: "origin:outlet d",
        level: "moderate",
      });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });

      // The club itself announces it. Same origin group would not matter; the level jumped.
      await addEvidence(storyId, {
        outlet: "Outlet D",
        group: "origin:outlet d",
        level: "official",
      });

      const development = await hasStoryDevelopedSince(db, storyId, created.reportId as string);
      expect(development.developed).toBe(true);
      expect(development.reason).toContain("stronger evidence");
    });

    it("reports the need for an update instead of creating a second article", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix);
      await addEvidence(storyId, { outlet: "Outlet E", group: "origin:outlet e", level: "strong" });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });

      await addEvidence(storyId, { outlet: "Outlet F", group: "origin:outlet f", level: "strong" });

      const second = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });

      expect(second.skipped).toBe(true);
      expect(second.needsUpdate).toBe(true);
      // Crucially, the same report — not a second one.
      expect(second.reportId).toBe(created.reportId);

      const all = await db
        .select({ id: reports.id })
        .from(reports)
        .where(eq(reports.storyId, storyId));
      expect(all).toHaveLength(1);
    });
  });

  describe("rewriting a live article", () => {
    it("updates the published article in place and records an update revision", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix, { verificationStatus: "strong" });
      await addEvidence(storyId, { outlet: "Outlet G", group: "origin:outlet g", level: "strong" });
      await addEvidence(storyId, { outlet: "Outlet H", group: "origin:outlet h", level: "strong" });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });
      const reportId = created.reportId as string;

      await db.update(reports).set({ editorialStatus: "APPROVED" }).where(eq(reports.id, reportId));
      const published = await publishReportById(db, reportId, { trigger: "automatic" });
      expect(published.published).toBe(true);

      // The club confirms it.
      await addEvidence(storyId, {
        outlet: "Outlet I",
        group: "official:brentford",
        level: "official",
      });
      await db
        .update(stories)
        // The stage advances with the evidence. BR-002 caps confirmation wording at the transfer
        // stage, so a story still at "negotiations" could not be worded as a completed deal
        // however official the source — the rule working, not a fixture detail.
        .set({ verificationStatus: "official", transferStage: "completed" })
        .where(eq(stories.id, storyId));

      const updated = await updateReportFromEvidence(db, reportId, {
        aiProvider: stubProvider({ body: UPDATED_BODY, confirmationStatus: "official" }),
        dailyCostLimitUsd: null,
      });

      expect(updated.updated).toBe(true);

      const [row] = await db.select().from(reports).where(eq(reports.id, reportId));
      expect(row?.body).toContain("have confirmed the signing");
      // Still live, and still the same article: no second URL for one event.
      expect(row?.publicationStatus).toBe("PUBLISHED");

      const pubs = await db
        .select({ id: publications.id })
        .from(publications)
        .where(eq(publications.reportId, reportId));
      expect(pubs).toHaveLength(1);

      const revisions = await db
        .select({ type: reportRevisions.revisionType, body: reportRevisions.body })
        .from(reportRevisions)
        .where(eq(reportRevisions.reportId, reportId));

      // An update, not a correction: the article was not wrong, the story moved. Readers are
      // shown correction notices, and a false one would be a claim we had got something wrong.
      expect(revisions.map((revision) => revision.type)).toContain("update");
      expect(revisions.map((revision) => revision.type)).not.toContain("correction");
      // The previous text is preserved exactly as readers saw it.
      expect(revisions[0]?.body).toContain("are reported to be in discussions");
    });

    it("rebuilds citations so an article never cites reporting it no longer rests on", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix, { verificationStatus: "strong" });
      await addEvidence(storyId, { outlet: "Outlet J", group: "origin:outlet j", level: "strong" });
      await addEvidence(storyId, { outlet: "Outlet K", group: "origin:outlet k", level: "strong" });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });
      const reportId = created.reportId as string;

      const before = await db
        .select({ id: reportSources.id })
        .from(reportSources)
        .where(eq(reportSources.reportId, reportId));
      expect(before.length).toBeGreaterThan(0);

      await updateReportFromEvidence(db, reportId, {
        aiProvider: stubProvider({ body: UPDATED_BODY }),
        dailyCostLimitUsd: null,
      });

      const after = await db
        .select({ evidenceId: reportSources.evidenceId })
        .from(reportSources)
        .where(eq(reportSources.reportId, reportId));

      const currentEvidence = await db
        .select({ id: evidence.id })
        .from(evidence)
        .where(eq(evidence.storyId, storyId));
      const currentIds = new Set(currentEvidence.map((row) => row.id));

      expect(after.length).toBeGreaterThan(0);
      for (const row of after) {
        expect(currentIds.has(row.evidenceId)).toBe(true);
      }
    });

    it("leaves a live article untouched when the rewrite would not pass validation", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix, { verificationStatus: "strong" });
      await addEvidence(storyId, { outlet: "Outlet L", group: "origin:outlet l", level: "strong" });
      await addEvidence(storyId, { outlet: "Outlet M", group: "origin:outlet m", level: "strong" });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });
      const reportId = created.reportId as string;

      await db.update(reports).set({ editorialStatus: "APPROVED" }).where(eq(reports.id, reportId));
      const published = await publishReportById(db, reportId, { trigger: "automatic" });
      expect(published.published).toBe(true);

      const [live] = await db.select().from(reports).where(eq(reports.id, reportId));
      expect(live?.editorialStatus).toBe("PUBLISHED");

      // Once a PUBLISHED article's text is swapped, no transition can pull it back into the
      // review queue — so a rewrite citing fabricated evidence must never be committed.
      const updated = await updateReportFromEvidence(db, reportId, {
        aiProvider: stubProvider({ body: UPDATED_BODY, invalid: true }),
        dailyCostLimitUsd: null,
      });

      expect(updated.updated).toBe(false);
      expect(updated.skipReason).toContain("live article is unchanged");

      const [after] = await db.select().from(reports).where(eq(reports.id, reportId));
      expect(after?.body).toBe(live?.body);
      expect(after?.title).toBe(live?.title);
      expect(after?.publicationStatus).toBe("PUBLISHED");
    });

    it("never overwrites an article a person has edited", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const storyId = await createStory(suffix, { verificationStatus: "strong" });
      await addEvidence(storyId, { outlet: "Outlet N", group: "origin:outlet n", level: "strong" });

      const created = await generateReportForStory(db, storyId, {
        aiProvider: stubProvider(),
        dailyCostLimitUsd: null,
      });
      const reportId = created.reportId as string;

      await db.update(reports).set({ generatedBy: "ai+human" }).where(eq(reports.id, reportId));

      const updated = await updateReportFromEvidence(db, reportId, {
        aiProvider: stubProvider({ body: UPDATED_BODY }),
        dailyCostLimitUsd: null,
      });

      expect(updated.updated).toBe(false);
      expect(updated.skipReason).toContain("edited by a person");
    });
  });

  describe("late coverage joins the story it belongs to", () => {
    it("attaches an item to a story that has already produced an article", async () => {
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const title = `Leeds United complete the signing of their Croatian midfielder ${suffix}`;

      const storyId = await createStory(suffix, {
        title,
        processingStatus: "REPORT_GENERATED",
        lastUpdatedAt: new Date(),
      });

      const sourceId = await createSource(`Late outlet ${suffix}`);
      const url = `https://late-outlet.example.com/${suffix}`;
      const [item] = await db
        .insert(newsItems)
        .values({
          sourceId,
          originalUrl: url,
          canonicalUrl: url,
          originalTitle: title,
          permittedExcerpt: "Leeds United have completed the signing of the Croatian midfielder.",
          contentHash: `hash-${url}`,
          normalizedContentHash: `nhash-${url}`,
          processingStatus: "CLASSIFIED",
          sourceMetadata: {
            classification: {
              category: "transfers",
              storyType: "transfer",
              transferStage: "completed",
              importanceScore: 70,
            },
          },
        })
        .returning({ id: newsItems.id });

      const matched = await matchNewsItemToStory(db, item?.id as string);

      // Before this change, a published story could not absorb anything, so late coverage
      // opened a parallel story and the site ended up with two articles about one event.
      expect(matched.created).toBe(false);
      expect(matched.storyId).toBe(storyId);

      const [story] = await db.select().from(stories).where(eq(stories.id, storyId));
      expect(story?.processingStatus).toBe("PROCESSING");
    });
  });
});
