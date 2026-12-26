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
import { correctReportById } from "../src/jobs/correct-report";
import { publishReportById } from "../src/jobs/publish-report";

const { db, client } = createDb();
const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];

const VALID_BODY = `Arsenal are reported to be in discussions with Real Sociedad about a possible move for their Spain international, according to reporting from two separate outlets this week.

Neither club has commented publicly and no agreement has been announced. The discussions are described as ongoing rather than concluded, and the figures mentioned differ between the outlets covering it.

Any move would still require the clubs to agree a structure for the payment, which would normally take several more days to resolve. Readers should treat the reported timeline with caution until a club says something on the record.`;

/**
 * Headlines that share few content words.
 *
 * Duplicate detection now compares a draft against everything published in the last 72 hours
 * across *all* stories, not just its own. Fixtures that reused one headline were therefore
 * refused as duplicates of each other — correctly, since that is exactly the near-identical
 * article the check exists to stop. Appending a unique suffix does not help: similarity is
 * token overlap, and one extra token leaves two headlines over the threshold.
 */
const DISTINCT_HEADLINES = [
  "Arsenal in talks with Real Sociedad over Spain midfielder",
  "Liverpool weigh January move for Portuguese defender",
  "Chelsea reject opening bid for academy forward",
  "Manchester City monitor Brazilian winger ahead of window",
  "Tottenham close on deal for Dutch goalkeeper",
  "Manchester United hold discussions about Italian full-back",
  "Newcastle consider loan swoop for French striker",
  "Aston Villa open negotiations over Argentine playmaker",
  "Brighton track Scandinavian centre-half for summer",
  "West Ham sound out veteran Belgian holding player",
];

let headlineCursor = 0;

function nextDistinctHeadline(): string {
  const headline = DISTINCT_HEADLINES[headlineCursor % DISTINCT_HEADLINES.length] as string;
  const cycle = Math.floor(headlineCursor / DISTINCT_HEADLINES.length);
  headlineCursor += 1;
  // Past one full cycle, distinguish by a season reference rather than a random token, which
  // keeps later fixtures below the similarity threshold against earlier runs too.
  return cycle === 0 ? headline : `${headline} during window ${cycle + 1}`;
}

async function seedPublishableReport(options: {
  editorialStatus?: string;
  verificationStatus?: string;
  transferStage?: string;
  confirmationStatus?: string;
  title?: string;
  withEvidence?: boolean;
}) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const [story] = await db
    .insert(stories)
    .values({
      title: `Story ${suffix}`,
      slug: `story-${suffix}`,
      summary: "Test story.",
      primaryCategory: "transfers",
      storyType: "transfer",
      transferStage: options.transferStage ?? "negotiations",
      importanceScore: "70.00",
      verificationStatus: options.verificationStatus ?? "strong",
      processingStatus: "REPORT_GENERATED",
    })
    .returning({ id: stories.id });
  if (!story) {
    throw new Error("Failed to insert test story");
  }
  createdStoryIds.push(story.id);

  const [report] = await db
    .insert(reports)
    .values({
      storyId: story.id,
      title: options.title ?? nextDistinctHeadline(),
      slug: `report-${suffix}`,
      summary:
        "Arsenal are reported to be in discussions with Real Sociedad about a move for their Spain midfielder, according to two outlets.",
      body: VALID_BODY,
      primaryCategory: "transfers",
      reportType: "transfer_update",
      confirmationStatus: options.confirmationStatus ?? "attributed_report",
      editorialStatus: options.editorialStatus ?? "READY_TO_PUBLISH",
      publicationStatus: "UNPUBLISHED",
      generatedBy: "ai",
      promptVersion: "v1",
      modelName: "stub-model",
    })
    .returning({ id: reports.id });
  if (!report) {
    throw new Error("Failed to insert test report");
  }

  if (options.withEvidence !== false) {
    for (const outlet of [
      { name: "BBC", group: "source:bbc" },
      { name: "Guardian", group: "source:guardian" },
    ]) {
      const slug = outlet.name.toLowerCase();
      const [source] = await db
        .insert(sources)
        .values({
          name: `${outlet.name} ${suffix}`,
          baseUrl: `https://${slug}.example.com`,
          sourceType: "rss",
          endpointUrl: `https://${slug}.example.com/feed-${suffix}.xml`,
          reliabilityLevel: "high",
          licenseType: "public_rss",
        })
        .returning({ id: sources.id });
      if (!source) {
        throw new Error("Failed to insert test source");
      }
      createdSourceIds.push(source.id);

      const url = `https://${slug}.example.com/${suffix}`;
      const [item] = await db
        .insert(newsItems)
        .values({
          sourceId: source.id,
          originalUrl: url,
          canonicalUrl: url,
          originalTitle: `${outlet.name} report`,
          permittedExcerpt: `${outlet.name} understands the clubs are discussing a deal.`,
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

      const [evidenceRow] = await db
        .insert(evidence)
        .values({
          storyId: story.id,
          newsItemId: item.id,
          claimText: `${outlet.name} reports the clubs are in discussions.`,
          evidenceLevel: "strong",
          sourceIndependenceGroup: outlet.group,
          confidence: "0.800",
          evaluationReason: "Test fixture.",
        })
        .returning({ id: evidence.id });
      if (!evidenceRow) {
        throw new Error("Failed to insert test evidence");
      }

      await db.insert(reportSources).values({
        reportId: report.id,
        newsItemId: item.id,
        evidenceId: evidenceRow.id,
        attributionText: `Reported by ${outlet.name}`,
      });
    }
  }

  return report.id;
}

describe("Phase 5 — publishing, idempotency, and corrections", () => {
  beforeAll(async () => {
    await seedReferenceData(db);
    await db
      .update(editorialPolicies)
      .set({
        requiresManualReview: false,
        automaticPublishEnabled: true,
        minimumEvidenceLevel: "strong",
        globalKillSwitch: false,
        // This suite exercises publishing mechanics, which means publishing far more articles
        // in an hour than a real category ever would. The hourly ceiling has its own tests in
        // phase7.test.ts and rules.test.ts.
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
        globalKillSwitch: false,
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

  it("publishes an approved report to the website (Flow A)", async () => {
    const reportId = await seedPublishableReport({});
    const result = await publishReportById(db, reportId, { siteUrl: "https://news.example.com" });

    expect(result.published).toBe(true);
    expect(result.publicUrl).toContain("https://news.example.com/articles/");

    const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
    expect(report?.editorialStatus).toBe("PUBLISHED");
    expect(report?.publicationStatus).toBe("PUBLISHED");

    const [publication] = await db
      .select()
      .from(publications)
      .where(eq(publications.reportId, reportId))
      .limit(1);
    expect(publication?.status).toBe("PUBLISHED");
    expect(publication?.publishedAt).toBeInstanceOf(Date);
    expect(publication?.unpublishedAt).toBeNull();
  });

  it("is idempotent: republishing never creates a second article (BR-008)", async () => {
    const reportId = await seedPublishableReport({});

    const first = await publishReportById(db, reportId);
    const second = await publishReportById(db, reportId);
    const third = await publishReportById(db, reportId);

    expect(first.published).toBe(true);
    expect(second.alreadyPublished).toBe(true);
    expect(second.published).toBe(false);
    expect(third.alreadyPublished).toBe(true);

    const allPublications = await db
      .select()
      .from(publications)
      .where(eq(publications.reportId, reportId));
    expect(allPublications).toHaveLength(1);
    expect(allPublications[0]?.id).toBe(first.publicationId);
  });

  it("completes a publication left in an uncertain state rather than duplicating it", async () => {
    const reportId = await seedPublishableReport({});
    await publishReportById(db, reportId);

    // Simulate a publish whose outcome was never confirmed.
    await db
      .update(publications)
      .set({ publishedAt: null })
      .where(eq(publications.reportId, reportId));
    await db.update(reports).set({ editorialStatus: "PUBLISHING" }).where(eq(reports.id, reportId));

    const retry = await publishReportById(db, reportId);
    expect(retry.published).toBe(true);

    const allPublications = await db
      .select()
      .from(publications)
      .where(eq(publications.reportId, reportId));
    expect(allPublications).toHaveLength(1);
    expect(allPublications[0]?.publishedAt).toBeInstanceOf(Date);
  });

  it("refuses to publish a report that was never approved", async () => {
    const reportId = await seedPublishableReport({ editorialStatus: "NEEDS_REVIEW" });
    const result = await publishReportById(db, reportId);

    expect(result.published).toBe(false);
    expect(result.reason).toContain("not publishable");

    const allPublications = await db
      .select()
      .from(publications)
      .where(eq(publications.reportId, reportId));
    expect(allPublications).toHaveLength(0);
  });

  it("refuses to publish a report with no source references (FR-PUBLISH-011)", async () => {
    const reportId = await seedPublishableReport({ withEvidence: false });
    const result = await publishReportById(db, reportId);

    expect(result.published).toBe(false);
    expect(result.validation?.findings.map((item) => item.code)).toContain("NO_SOURCE_REFERENCES");
  });

  it("blocks automatic publishing while the global kill switch is engaged (FR-OPS-007)", async () => {
    const reportId = await seedPublishableReport({});
    await db.update(editorialPolicies).set({ globalKillSwitch: true });

    try {
      const automatic = await publishReportById(db, reportId, { trigger: "automatic" });
      expect(automatic.published).toBe(false);
      expect(automatic.validation?.findings.map((item) => item.code)).toContain(
        "POLICY_KILL_SWITCH",
      );

      // An administrator may still publish by hand; the switch governs automation.
      const manual = await publishReportById(db, reportId, { trigger: "manual" });
      expect(manual.published).toBe(true);
    } finally {
      await db.update(editorialPolicies).set({ globalKillSwitch: false });
    }
  });

  it("corrects a published article and keeps it live (Flow E)", async () => {
    const reportId = await seedPublishableReport({});
    await publishReportById(db, reportId);

    const corrected = await correctReportById(db, {
      reportId,
      editedBy: "admin-user",
      correctionReason: "The reported fee was wrong in the second paragraph.",
      body: `${VALID_BODY}\n\nThis paragraph replaces the incorrect figure reported earlier.`,
    });

    expect(corrected.editorialStatus).toBe("CORRECTED");

    const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
    expect(report?.editorialStatus).toBe("CORRECTED");
    // A corrected article stays published.
    expect(report?.publicationStatus).toBe("PUBLISHED");

    const revisions = await db
      .select()
      .from(reportRevisions)
      .where(eq(reportRevisions.reportId, reportId));
    expect(revisions).toHaveLength(1);
    expect(revisions[0]?.revisionType).toBe("correction");
    // The revision holds the text as readers saw it before the correction.
    expect(revisions[0]?.body).toBe(VALID_BODY);

    const [publication] = await db
      .select()
      .from(publications)
      .where(eq(publications.reportId, reportId))
      .limit(1);
    expect(publication?.status).toBe("PUBLISHED");
    expect(publication?.unpublishedAt).toBeNull();
  });

  it("refuses to correct an article that was never published", async () => {
    const reportId = await seedPublishableReport({ editorialStatus: "NEEDS_REVIEW" });

    await expect(
      correctReportById(db, {
        reportId,
        editedBy: "admin-user",
        correctionReason: "Nothing to correct yet.",
        body: VALID_BODY,
      }),
    ).rejects.toThrow("Only a published article can be corrected");
  });

  it("requires a reason and a change to correct an article", async () => {
    const reportId = await seedPublishableReport({});
    await publishReportById(db, reportId);

    await expect(
      correctReportById(db, {
        reportId,
        editedBy: "admin-user",
        correctionReason: "   ",
        body: VALID_BODY,
      }),
    ).rejects.toThrow("correction reason is required");

    await expect(
      correctReportById(db, {
        reportId,
        editedBy: "admin-user",
        correctionReason: "A reason without any change",
      }),
    ).rejects.toThrow("must change the title, summary, or body");
  });
});
