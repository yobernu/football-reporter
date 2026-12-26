import type { AICompletionRequest, AICompletionResult, AIProvider } from "@football-reporter/ai";
import {
  aiRuns,
  createDb,
  eq,
  editorialPolicies,
  evidence,
  inArray,
  newsItems,
  reportSources,
  reports,
  seedReferenceData,
  sources,
  stories,
  storyNewsItems,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateReportForStory } from "../src/jobs/generate-report";
import { recheckReportById, validateReportById } from "../src/jobs/validate-report";

const { db, client } = createDb();
const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];

const ORIGINAL_BODY = `Arsenal are reported to be in discussions with Real Sociedad about a possible move for their Spain international, according to reporting from two separate outlets this week.

Neither club has commented publicly and no agreement has been announced. The discussions are described as ongoing rather than concluded, and the figures mentioned differ between the outlets covering it.

Any move would still require the clubs to agree a structure for the payment, which would normally take several more days to resolve. Readers should treat the reported timeline with caution until one of the clubs says something on the record about where matters stand.`;

interface StubOptions {
  /** Overrides applied to the generated report JSON. */
  report?: Record<string, unknown>;
  /** Evidence ids the stub cites; defaults to every id found in the prompt. */
  citeEvidenceIds?: string[];
  reviewPass?: boolean;
}

function createStubAiProvider(options: StubOptions = {}): AIProvider {
  return {
    name: "stub",
    modelName: "stub-model",
    isConfigured: () => true,
    async complete(request: AICompletionRequest): Promise<AICompletionResult> {
      if (request.task === "editorial-review") {
        return {
          text: JSON.stringify({
            pass: options.reviewPass ?? true,
            misleadingHeadline: false,
            attributionOk: true,
            copiedFromSource: false,
            issues:
              options.reviewPass === false
                ? [
                    {
                      type: "unsupported_statement",
                      severity: "error",
                      quote: "no agreement has been announced",
                      description: "Reviewer flagged this as unsupported.",
                    },
                  ]
                : [],
            reason: "Stubbed review.",
          }),
          provider: "stub",
          modelName: "stub-model",
        };
      }

      const evidenceIds =
        options.citeEvidenceIds ??
        [...request.userPrompt.matchAll(/Evidence id:\s*([0-9a-f-]{36})/g)].map(
          (match) => match[1] as string,
        );

      return {
        text: JSON.stringify({
          title: "Arsenal in talks with Real Sociedad over Spain midfielder",
          slug: `arsenal-talks-real-sociedad-${Date.now()}`,
          summary:
            "Arsenal are reported to be in discussions with Real Sociedad about a move for their Spain midfielder, according to two outlets.",
          body: ORIGINAL_BODY,
          category: "transfers",
          reportType: "transfer_update",
          confirmationStatus: "attributed_report",
          relatedEntities: [{ type: "team", name: "Arsenal" }],
          claims: [
            {
              text: "Arsenal are in discussions with Real Sociedad.",
              evidenceIds,
              status: "attributed_report",
            },
          ],
          publishEligible: true,
          rejectionReasons: [],
          ...options.report,
        }),
        provider: "stub",
        modelName: "stub-model",
      };
    },
  };
}

async function createSource(name: string, reliability: string) {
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
    })
    .returning({ id: sources.id });
  if (!row) {
    throw new Error("Failed to insert test source");
  }
  createdSourceIds.push(row.id);
  return row.id;
}

/** Builds a story that already has evidence, as Phase 3 would leave it. */
async function createStoryWithEvidence(options: {
  verificationStatus: string;
  transferStage: string | null;
  importanceScore: string;
  processingStatus?: string;
  outlets: Array<{ name: string; reliability: string; group: string; level: string }>;
}) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const [story] = await db
    .insert(stories)
    .values({
      title: `Arsenal and Real Sociedad discussions ${suffix}`,
      slug: `arsenal-real-sociedad-${suffix}`,
      summary: "Reported discussions between the clubs.",
      primaryCategory: "transfers",
      storyType: "transfer",
      transferStage: options.transferStage,
      importanceScore: options.importanceScore,
      verificationStatus: options.verificationStatus,
      processingStatus: options.processingStatus ?? "VERIFIED",
    })
    .returning({ id: stories.id });

  if (!story) {
    throw new Error("Failed to insert test story");
  }
  createdStoryIds.push(story.id);

  for (const outlet of options.outlets) {
    const sourceId = await createSource(`${outlet.name} ${suffix}`, outlet.reliability);
    const url = `https://${outlet.name.toLowerCase().replace(/\W+/g, "-")}.example.com/${suffix}`;
    const [item] = await db
      .insert(newsItems)
      .values({
        sourceId,
        originalUrl: url,
        canonicalUrl: url,
        originalTitle: `${outlet.name} report on the discussions`,
        permittedExcerpt: `${outlet.name} understands the clubs are discussing a possible deal for the midfielder.`,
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
      .values({ storyId: story.id, newsItemId: item.id, relationshipType: "supporting" });

    await db.insert(evidence).values({
      storyId: story.id,
      newsItemId: item.id,
      claimText: `${outlet.name} reports the clubs are in discussions.`,
      evidenceLevel: outlet.level,
      sourceIndependenceGroup: outlet.group,
      confidence: "0.800",
      evaluationReason: "Test fixture.",
    });
  }

  return story.id;
}

describe("Phase 4 — report generation, validation, and editorial review", () => {
  beforeAll(async () => {
    await seedReferenceData(db);
    // The seeded transfers policy requires manual review; relax it so the automated
    // approval path can be exercised, then restore it in afterAll.
    await db
      .update(editorialPolicies)
      .set({
        requiresManualReview: false,
        automaticPublishEnabled: true,
        minimumEvidenceLevel: "strong",
        // See phase7.test.ts for the hourly ceiling; this suite publishes far more per hour
        // than a real category would.
        maxPublishesPerHour: null,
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
    for (const sourceId of createdSourceIds) {
      await db.delete(sources).where(eq(sources.id, sourceId));
    }
    await client.end();
  });

  it("generates a draft, records sources, and approves a well-evidenced report (Flow A)", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "strong",
      transferStage: "negotiations",
      importanceScore: "70.00",
      outlets: [
        { name: "BBC", reliability: "high", group: "source:bbc", level: "strong" },
        { name: "Guardian", reliability: "high", group: "source:guardian", level: "strong" },
      ],
    });

    const aiProvider = createStubAiProvider();
    const generated = await generateReportForStory(db, storyId, { aiProvider });

    expect(generated.skipped).toBe(false);
    expect(generated.reportId).toBeTruthy();

    const reportId = generated.reportId as string;
    const [draft] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);

    // Generation never publishes and never decides eligibility.
    expect(draft?.editorialStatus).toBe("DRAFT");
    expect(draft?.publicationStatus).toBe("UNPUBLISHED");
    expect(draft?.promptVersion).toBe("v1");
    expect(draft?.modelName).toBe("stub-model");

    const citedSources = await db
      .select()
      .from(reportSources)
      .where(eq(reportSources.reportId, reportId));
    expect(citedSources).toHaveLength(2);

    const [storyRow] = await db.select().from(stories).where(eq(stories.id, storyId)).limit(1);
    expect(storyRow?.processingStatus).toBe("REPORT_GENERATED");

    const validated = await validateReportById(db, reportId, { aiProvider });
    expect(validated.validation.findings).toEqual([]);
    expect(validated.validation.autoPublishEligible).toBe(true);
    expect(validated.editorialStatus).toBe("APPROVED");

    const runs = await db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.inputReference, `report:${reportId}`));
    expect(runs).toHaveLength(1);
    expect(runs[0]?.taskType).toBe("editorial-review");
  });

  it("holds an unverified transfer rumour in NEEDS_REVIEW (Flow B)", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "weak",
      transferStage: "rumor",
      importanceScore: "60.00",
      processingStatus: "NEEDS_REVIEW",
      outlets: [{ name: "Tabloid", reliability: "low", group: "source:tabloid", level: "weak" }],
    });

    const aiProvider = createStubAiProvider({ report: { confirmationStatus: "rumor" } });
    const generated = await generateReportForStory(db, storyId, { aiProvider });
    const reportId = generated.reportId as string;

    const validated = await validateReportById(db, reportId, { aiProvider });

    expect(validated.editorialStatus).toBe("NEEDS_REVIEW");
    expect(validated.validation.autoPublishEligible).toBe(false);
    expect(validated.validation.findings.map((item) => item.code)).toContain(
      "POLICY_EVIDENCE_THRESHOLD",
    );
    // A weakly evidenced rumour is still editable by a human, just never automatic.
    expect(validated.validation.approvable).toBe(true);
  });

  it("refuses a report that overstates a rumour as confirmed (BR-002)", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "weak",
      transferStage: "rumor",
      importanceScore: "60.00",
      processingStatus: "NEEDS_REVIEW",
      outlets: [{ name: "Gossip", reliability: "low", group: "source:gossip", level: "weak" }],
    });

    const aiProvider = createStubAiProvider({
      report: {
        title: "Arsenal have signed the Real Sociedad midfielder in a completed deal",
        confirmationStatus: "official",
      },
    });

    const generated = await generateReportForStory(db, storyId, { aiProvider });
    const validated = await validateReportById(db, generated.reportId as string, { aiProvider });

    const codes = validated.validation.findings.map((item) => item.code);
    expect(codes).toContain("CONFIRMATION_OVERSTATED");
    expect(codes).toContain("RUMOR_WORDED_AS_CONFIRMED");
    expect(validated.editorialStatus).toBe("NEEDS_REVIEW");
    // An editor cannot wave this through.
    expect(validated.validation.approvable).toBe(false);
  });

  it("discards fabricated evidence references and blocks the report (FR-AI-006)", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "strong",
      transferStage: "negotiations",
      importanceScore: "70.00",
      outlets: [
        { name: "Sky", reliability: "high", group: "source:sky", level: "strong" },
        { name: "Times", reliability: "high", group: "source:times", level: "strong" },
      ],
    });

    const aiProvider = createStubAiProvider({
      citeEvidenceIds: ["99999999-9999-4999-8999-999999999999"],
    });

    const generated = await generateReportForStory(db, storyId, { aiProvider });
    const reportId = generated.reportId as string;

    // The fabricated id never becomes a source reference.
    const citedSources = await db
      .select()
      .from(reportSources)
      .where(eq(reportSources.reportId, reportId));
    expect(citedSources).toHaveLength(0);

    const validated = await validateReportById(db, reportId, { aiProvider });
    expect(validated.validation.findings.map((item) => item.code)).toContain(
      "NO_SOURCE_REFERENCES",
    );
    expect(validated.validation.approvable).toBe(false);
    expect(validated.editorialStatus).toBe("NEEDS_REVIEW");
  });

  it("treats a failing AI reviewer verdict as advisory, not as approval", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "strong",
      transferStage: "negotiations",
      importanceScore: "70.00",
      outlets: [
        { name: "Athletic", reliability: "high", group: "source:athletic", level: "strong" },
        { name: "Telegraph", reliability: "high", group: "source:telegraph", level: "strong" },
      ],
    });

    const aiProvider = createStubAiProvider({ reviewPass: false });
    const generated = await generateReportForStory(db, storyId, { aiProvider });
    const validated = await validateReportById(db, generated.reportId as string, { aiProvider });

    const aiFindings = validated.validation.findings.filter(
      (item) => item.code === "AI_REVIEW_FAILED",
    );
    expect(aiFindings).toHaveLength(1);
    // The reviewer called it an error, but an AI verdict can only ever be a warning.
    expect(aiFindings[0]?.severity).toBe("warning");
    expect(validated.editorialStatus).toBe("NEEDS_REVIEW");
    expect(validated.validation.approvable).toBe(true);
  });

  it("skips generation below the importance threshold without discarding the story", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "strong",
      transferStage: "negotiations",
      importanceScore: "5.00",
      outlets: [{ name: "Local", reliability: "medium", group: "source:local", level: "moderate" }],
    });

    const result = await generateReportForStory(db, storyId, {
      aiProvider: createStubAiProvider(),
    });

    expect(result.skipped).toBe(true);
    expect(result.reportId).toBeNull();
    expect(result.skipReason).toContain("below the");

    const [storyRow] = await db.select().from(stories).where(eq(stories.id, storyId)).limit(1);
    expect(storyRow?.processingStatus).toBe("VERIFIED");
  });

  it("does not generate a second report while one is already open (Flow C)", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "strong",
      transferStage: "negotiations",
      importanceScore: "70.00",
      outlets: [
        { name: "Mirror", reliability: "high", group: "source:mirror", level: "strong" },
        { name: "Standard", reliability: "high", group: "source:standard", level: "strong" },
      ],
    });

    const aiProvider = createStubAiProvider();
    const first = await generateReportForStory(db, storyId, { aiProvider });
    const second = await generateReportForStory(db, storyId, { aiProvider });

    expect(second.skipped).toBe(true);
    expect(second.reportId).toBe(first.reportId);

    const allReports = await db.select().from(reports).where(eq(reports.storyId, storyId));
    expect(allReports).toHaveLength(1);
  });

  it("skips generation entirely when no AI provider is configured", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "strong",
      transferStage: "negotiations",
      importanceScore: "70.00",
      outlets: [{ name: "Offline", reliability: "high", group: "source:offline", level: "strong" }],
    });

    const result = await generateReportForStory(db, storyId, { aiProvider: null });
    expect(result.skipped).toBe(true);
    expect(result.skipReason).toContain("No AI provider");
  });

  it("re-validates on recheck and refuses to revive a rejected report", async () => {
    const storyId = await createStoryWithEvidence({
      verificationStatus: "strong",
      transferStage: "negotiations",
      importanceScore: "70.00",
      outlets: [
        { name: "Post", reliability: "high", group: "source:post", level: "strong" },
        { name: "Echo", reliability: "high", group: "source:echo", level: "strong" },
      ],
    });

    const aiProvider = createStubAiProvider();
    const generated = await generateReportForStory(db, storyId, { aiProvider });
    const reportId = generated.reportId as string;

    await validateReportById(db, reportId, { aiProvider });

    // Re-checking an approved report evaluates it in place and leaves the approval intact.
    const rechecked = await recheckReportById(db, reportId, { skipAiReview: true });
    expect("validation" in rechecked).toBe(true);
    if ("validation" in rechecked) {
      expect(rechecked.editorialStatus).toBe("APPROVED");
    }

    await db
      .update(reports)
      .set({ editorialStatus: "REJECTED", rejectionReason: "Test rejection" })
      .where(eq(reports.id, reportId));

    const afterRejection = await recheckReportById(db, reportId, { skipAiReview: true });
    expect("skipped" in afterRejection && afterRejection.skipped).toBe(true);

    const [row] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
    expect(row?.editorialStatus).toBe("REJECTED");
  });
});
