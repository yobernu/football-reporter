import {
  adminAuditLogs,
  createDb,
  editorialPolicies,
  eq,
  evidence,
  inArray,
  newsItems,
  reportRevisions,
  reportSources,
  reports,
  sources,
  stories,
  storyNewsItems,
  user,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../src/app";

const { db, client } = createDb();
const testAdminEmail = `reports-admin-${Date.now()}@football-reporter.local`;
const testPassword = "TestPassword123!";

const testApp = createApiApp({
  db,
  allowLocalhostSources: true,
  sourceCollectEnqueuer: { async enqueue() {} },
});

async function request(path: string, init: RequestInit = {}) {
  return testApp.handle(new Request(`http://localhost${path}`, init));
}

const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];
let sessionCookie = "";
let goodReportId = "";
let rumourReportId = "";

const VALID_BODY = `Arsenal are reported to be in discussions with Real Sociedad about a possible move for their Spain international, according to reporting from two separate outlets this week.

Neither club has commented publicly and no agreement has been announced. The discussions are described as ongoing rather than concluded, and the figures mentioned differ between the outlets covering it.

Any move would still require the clubs to agree a structure for the payment, which would normally take several more days to resolve. Readers should treat the reported timeline with caution until a club says something on the record.`;

async function seedStoryWithReport(options: {
  verificationStatus: string;
  transferStage: string;
  confirmationStatus: string;
  title: string;
  outlets: Array<{ name: string; group: string; level: string; reliability: string }>;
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
      transferStage: options.transferStage,
      importanceScore: "70.00",
      verificationStatus: options.verificationStatus,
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
      title: options.title,
      slug: `report-${suffix}`,
      summary:
        "Arsenal are reported to be in discussions with Real Sociedad about a move for their Spain midfielder, according to two outlets.",
      body: VALID_BODY,
      primaryCategory: "transfers",
      reportType: "transfer_update",
      confirmationStatus: options.confirmationStatus,
      editorialStatus: "NEEDS_REVIEW",
      publicationStatus: "UNPUBLISHED",
      generatedBy: "ai",
      promptVersion: "v1",
      modelName: "stub-model",
    })
    .returning({ id: reports.id });
  if (!report) {
    throw new Error("Failed to insert test report");
  }

  for (const outlet of options.outlets) {
    const slug = outlet.name.toLowerCase().replace(/\W+/g, "-");
    const [source] = await db
      .insert(sources)
      .values({
        name: `${outlet.name} ${suffix}`,
        baseUrl: `https://${slug}.example.com`,
        sourceType: "rss",
        endpointUrl: `https://${slug}.example.com/feed-${suffix}.xml`,
        reliabilityLevel: outlet.reliability,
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
        evidenceLevel: outlet.level,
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

  return report.id;
}

describe("Phase 4 admin reports review queue API", () => {
  beforeAll(async () => {
    const signUpRes = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testAdminEmail,
        password: testPassword,
        name: "Reports Admin",
      }),
    });
    expect(signUpRes.status).toBe(200);

    const loginRes = await request("/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testAdminEmail, password: testPassword }),
    });
    expect(loginRes.status).toBe(200);
    sessionCookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

    await db
      .update(editorialPolicies)
      .set({ requiresManualReview: true, automaticPublishEnabled: false })
      .where(eq(editorialPolicies.category, "transfers"));

    goodReportId = await seedStoryWithReport({
      verificationStatus: "strong",
      transferStage: "negotiations",
      confirmationStatus: "attributed_report",
      title: "Arsenal in talks with Real Sociedad over Spain midfielder",
      outlets: [
        { name: "BBC", group: "source:bbc", level: "strong", reliability: "high" },
        { name: "Guardian", group: "source:guardian", level: "strong", reliability: "high" },
      ],
    });

    rumourReportId = await seedStoryWithReport({
      verificationStatus: "weak",
      transferStage: "rumor",
      confirmationStatus: "official",
      title: "Arsenal have signed the Real Sociedad midfielder in a completed deal",
      outlets: [{ name: "Gossip", group: "source:gossip", level: "weak", reliability: "low" }],
    });
  });

  afterAll(async () => {
    const [testUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, testAdminEmail))
      .limit(1);

    if (testUser) {
      await db.delete(adminAuditLogs).where(eq(adminAuditLogs.userId, testUser.id));
    }
    if (createdStoryIds.length > 0) {
      await db.delete(stories).where(inArray(stories.id, createdStoryIds));
    }
    for (const sourceId of createdSourceIds) {
      await db.delete(sources).where(eq(sources.id, sourceId));
    }
    if (testUser) {
      await db.delete(user).where(eq(user.id, testUser.id));
    }
    await client.end();
  });

  it("rejects unauthenticated access to every report endpoint", async () => {
    expect((await request("/api/v1/admin/reports")).status).toBe(401);
    expect((await request(`/api/v1/admin/reports/${goodReportId}`)).status).toBe(401);
    expect(
      (await request(`/api/v1/admin/reports/${goodReportId}/approve`, { method: "POST" })).status,
    ).toBe(401);
  });

  it("never exposes reports or drafts on public routes", async () => {
    // The admin review queue has no public mirror at all.
    for (const path of ["/api/v1/reports", `/api/v1/reports/${goodReportId}`]) {
      expect((await request(path)).status).toBe(404);
    }

    // The public articles listing exists (Phase 5), but a report still in review is not in it.
    const listing = await request("/api/v1/articles?pageSize=50");
    expect(listing.status).toBe(200);
    expect(await listing.text()).not.toContain(goodReportId);
  });

  it("lists the review queue with source counts", async () => {
    const res = await request("/api/v1/admin/reports?editorialStatus=NEEDS_REVIEW&pageSize=50", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      reports: Array<{ id: string; sourceCount: number; storyVerificationStatus: string }>;
    };

    const good = body.reports.find((report) => report.id === goodReportId);
    expect(good?.sourceCount).toBe(2);
    expect(good?.storyVerificationStatus).toBe("strong");
  });

  it("returns the report with its evidence side by side", async () => {
    const res = await request(`/api/v1/admin/reports/${goodReportId}`, {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      report: { id: string; modelName: string; promptVersion: string };
      sources: Array<{ evidenceId: string; permittedExcerpt: string; sourceName: string }>;
      validation: { approvable: boolean; confirmationCeiling: string };
    };

    expect(body.report.id).toBe(goodReportId);
    expect(body.report.promptVersion).toBe("v1");
    expect(body.sources).toHaveLength(2);
    expect(body.sources[0]?.permittedExcerpt).toBeTruthy();
    expect(body.validation.confirmationCeiling).toBe("attributed_report");
  });

  it("refuses to approve a rumour worded as a confirmed transfer (BR-002)", async () => {
    const res = await request(`/api/v1/admin/reports/${rumourReportId}/approve`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toContain("CONFIRMATION_OVERSTATED");

    const [row] = await db.select().from(reports).where(eq(reports.id, rumourReportId)).limit(1);
    expect(row?.editorialStatus).toBe("NEEDS_REVIEW");
  });

  it("records a revision when an administrator edits a report", async () => {
    const res = await request(`/api/v1/admin/reports/${goodReportId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        title: "Arsenal hold talks with Real Sociedad over their Spain midfielder",
        revisionReason: "Tightened the headline wording",
      }),
    });
    expect(res.status).toBe(200);

    const revisions = await db
      .select()
      .from(reportRevisions)
      .where(eq(reportRevisions.reportId, goodReportId));

    expect(revisions).toHaveLength(1);
    // The revision stores the pre-edit text.
    expect(revisions[0]?.title).toBe("Arsenal in talks with Real Sociedad over Spain midfielder");
    expect(revisions[0]?.revisionReason).toBe("Tightened the headline wording");

    const [row] = await db.select().from(reports).where(eq(reports.id, goodReportId)).limit(1);
    expect(row?.title).toBe("Arsenal hold talks with Real Sociedad over their Spain midfielder");
    expect(row?.generatedBy).toBe("ai+human");
  });

  it("requires at least one edited field and a revision reason", async () => {
    const noFields = await request(`/api/v1/admin/reports/${goodReportId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ revisionReason: "No actual change" }),
    });
    expect(noFields.status).toBe(400);

    const noReason = await request(`/api/v1/admin/reports/${goodReportId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ title: "A perfectly reasonable replacement headline here" }),
    });
    expect(noReason.status).toBe(400);
  });

  it("requires a reason to reject a report (FR-EDITORIAL-006)", async () => {
    const noReason = await request(`/api/v1/admin/reports/${rumourReportId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({}),
    });
    expect(noReason.status).toBe(400);

    const blankReason = await request(`/api/v1/admin/reports/${rumourReportId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ reason: "  " }),
    });
    expect(blankReason.status).toBe(400);
  });

  it("approves a well-evidenced report despite policy warnings and queues it", async () => {
    const res = await request(`/api/v1/admin/reports/${goodReportId}/approve`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      report: { editorialStatus: string; publicationStatus: string };
      validation: { autoPublishEligible: boolean; approvable: boolean };
    };

    // Manual review was required by policy, so automation was blocked but the editor was not.
    expect(body.validation.autoPublishEligible).toBe(false);
    expect(body.validation.approvable).toBe(true);
    expect(body.report.editorialStatus).toBe("READY_TO_PUBLISH");
    // Phase 4 stops at the editorial decision; publishing itself lands in Phase 5.
    expect(body.report.publicationStatus).toBe("UNPUBLISHED");
  });

  it("rejects a report with a stored reason and refuses to edit it afterwards", async () => {
    const res = await request(`/api/v1/admin/reports/${rumourReportId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ reason: "Rumour presented as a completed transfer" }),
    });
    expect(res.status).toBe(200);

    const [row] = await db.select().from(reports).where(eq(reports.id, rumourReportId)).limit(1);
    expect(row?.editorialStatus).toBe("REJECTED");
    expect(row?.rejectionReason).toBe("Rumour presented as a completed transfer");

    const editRes = await request(`/api/v1/admin/reports/${rumourReportId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        title: "Trying to edit a rejected report with a long enough headline",
        revisionReason: "Should not be allowed",
      }),
    });
    expect(editRes.status).toBe(409);
  });

  it("audits every editorial decision", async () => {
    const [testUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, testAdminEmail))
      .limit(1);

    const logs = await db
      .select()
      .from(adminAuditLogs)
      .where(eq(adminAuditLogs.userId, testUser?.id ?? ""));

    const actions = logs.map((log) => log.action);
    expect(actions).toContain("report.edit");
    expect(actions).toContain("report.approve");
    expect(actions).toContain("report.reject");
  });
});
