import {
  adminAuditLogs,
  createDb,
  editorialPolicies,
  eq,
  fixtures,
  evidence,
  inArray,
  newsItems,
  publications,
  reportSources,
  reports,
  seedReferenceData,
  sources,
  stories,
  storyEntities,
  storyNewsItems,
  teams,
  user,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../src/app";

const { db, client } = createDb();
const testAdminEmail = `public-admin-${Date.now()}@football-reporter.local`;
const testPassword = "TestPassword123!";

const publishEnqueued: unknown[] = [];
const correctEnqueued: unknown[] = [];

const testApp = createApiApp({
  db,
  allowLocalhostSources: true,
  sourceCollectEnqueuer: { async enqueue() {} },
  reportPublishEnqueuer: {
    async enqueuePublish(payload) {
      publishEnqueued.push(payload);
    },
    async enqueueCorrection(payload) {
      correctEnqueued.push(payload);
    },
  },
});

async function request(path: string, init: RequestInit = {}) {
  return testApp.handle(new Request(`http://localhost${path}`, init));
}

const createdSourceIds: string[] = [];
const createdStoryIds: string[] = [];

let sessionCookie = "";
let publishedSlug = "";
let publishedReportId = "";
let draftSlug = "";
let retractedSlug = "";
let retractedReportId = "";
let arsenalTeamId = "";

const BODY = `Arsenal are reported to be in discussions with Real Sociedad about a possible move for their Spain international, according to reporting from two separate outlets this week.

Neither club has commented publicly and no agreement has been announced. The discussions are described as ongoing rather than concluded, and the figures mentioned differ between the outlets covering it.

Any move would still require the clubs to agree a structure for the payment, which would normally take several more days to resolve. Readers should treat the reported timeline with caution until a club says something on the record.`;

async function seedArticle(options: {
  title: string;
  category: string;
  editorialStatus: string;
  publicationStatus: string;
  publicationState?: "PUBLISHED" | "UNPUBLISHED" | "none";
  linkTeam?: boolean;
}) {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const [story] = await db
    .insert(stories)
    .values({
      title: `Story ${suffix}`,
      slug: `story-${suffix}`,
      summary: "Test story.",
      primaryCategory: options.category,
      storyType: "transfer",
      transferStage: "negotiations",
      importanceScore: "70.00",
      verificationStatus: "strong",
      processingStatus: "REPORT_GENERATED",
    })
    .returning({ id: stories.id });
  if (!story) {
    throw new Error("Failed to insert test story");
  }
  createdStoryIds.push(story.id);

  if (options.linkTeam && arsenalTeamId) {
    await db
      .insert(storyEntities)
      .values({ storyId: story.id, entityType: "team", entityId: arsenalTeamId });
  }

  const slug = `article-${suffix}`;
  const [report] = await db
    .insert(reports)
    .values({
      storyId: story.id,
      title: options.title,
      slug,
      summary:
        "Arsenal are reported to be in discussions with Real Sociedad about a move for their Spain midfielder, according to two outlets.",
      body: BODY,
      primaryCategory: options.category,
      reportType: "transfer_update",
      confirmationStatus: "attributed_report",
      editorialStatus: options.editorialStatus,
      publicationStatus: options.publicationStatus,
      generatedBy: "ai",
      promptVersion: "v1",
      modelName: "stub-model",
    })
    .returning({ id: reports.id });
  if (!report) {
    throw new Error("Failed to insert test report");
  }

  const [source] = await db
    .insert(sources)
    .values({
      name: `Outlet ${suffix}`,
      baseUrl: "https://outlet.example.com",
      sourceType: "rss",
      endpointUrl: `https://outlet.example.com/feed-${suffix}.xml`,
      reliabilityLevel: "high",
      licenseType: "public_rss",
    })
    .returning({ id: sources.id });
  if (!source) {
    throw new Error("Failed to insert test source");
  }
  createdSourceIds.push(source.id);

  const url = `https://outlet.example.com/${suffix}`;
  const [item] = await db
    .insert(newsItems)
    .values({
      sourceId: source.id,
      originalUrl: url,
      canonicalUrl: url,
      originalTitle: "Outlet report headline",
      permittedExcerpt: "The outlet understands the clubs are discussing a deal.",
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

  const [evidenceRow] = await db
    .insert(evidence)
    .values({
      storyId: story.id,
      newsItemId: item.id,
      claimText: "INTERNAL EVIDENCE NOTE that must never reach a public endpoint.",
      evidenceLevel: "strong",
      sourceIndependenceGroup: "source:outlet",
      confidence: "0.800",
      evaluationReason: "INTERNAL EVALUATION REASON that must never reach a public endpoint.",
    })
    .returning({ id: evidence.id });
  if (!evidenceRow) {
    throw new Error("Failed to insert test evidence");
  }

  await db.insert(reportSources).values({
    reportId: report.id,
    newsItemId: item.id,
    evidenceId: evidenceRow.id,
    attributionText: "Reported by Outlet",
  });

  if (options.publicationState && options.publicationState !== "none") {
    const now = new Date();
    await db.insert(publications).values({
      reportId: report.id,
      platform: "website",
      status: options.publicationState,
      publishedAt: now,
      unpublishedAt: options.publicationState === "UNPUBLISHED" ? now : null,
      publicUrl: `http://localhost:31302/articles/${slug}`,
    });
  }

  return { reportId: report.id, slug };
}

describe("Phase 5 public website API", () => {
  beforeAll(async () => {
    await seedReferenceData(db);

    const [arsenal] = await db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.slug, "arsenal"))
      .limit(1);
    arsenalTeamId = arsenal?.id ?? "";

    const signUpRes = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testAdminEmail,
        password: testPassword,
        name: "Public Admin",
      }),
    });
    expect(signUpRes.status).toBe(200);

    const loginRes = await request("/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testAdminEmail, password: testPassword }),
    });
    sessionCookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

    const published = await seedArticle({
      title: "Arsenal in talks with Real Sociedad over Spain midfielder Zubimendi",
      category: "transfers",
      editorialStatus: "PUBLISHED",
      publicationStatus: "PUBLISHED",
      publicationState: "PUBLISHED",
      linkTeam: true,
    });
    publishedSlug = published.slug;
    publishedReportId = published.reportId;

    const draft = await seedArticle({
      title: "A draft article about Chelsea that nobody should ever see",
      category: "transfers",
      editorialStatus: "NEEDS_REVIEW",
      publicationStatus: "UNPUBLISHED",
      publicationState: "none",
    });
    draftSlug = draft.slug;

    const retracted = await seedArticle({
      title: "A retracted article about Liverpool that must disappear",
      category: "club-news",
      editorialStatus: "RETRACTED",
      publicationStatus: "RETRACTED",
      publicationState: "UNPUBLISHED",
    });
    retractedSlug = retracted.slug;
    retractedReportId = retracted.reportId;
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
    await db.update(editorialPolicies).set({ globalKillSwitch: false });
    await client.end();
  });

  it("serves a published article with its sources and AI disclosure", async () => {
    const res = await request(`/api/v1/articles/${publishedSlug}`);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      article: { slug: string; body: string; isCorrected: boolean };
      sources: Array<{ sourceName: string; originalUrl: string; attributionText: string }>;
      corrections: unknown[];
      teams: Array<{ slug: string }>;
      aiDisclosure: string;
    };

    expect(body.article.slug).toBe(publishedSlug);
    expect(body.article.isCorrected).toBe(false);
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0]?.originalUrl).toContain("outlet.example.com");
    expect(body.teams.map((team) => team.slug)).toContain("arsenal");
    expect(body.aiDisclosure).toContain("AI assistance");
  });

  it("never exposes internal evidence notes through the public article endpoint", async () => {
    const res = await request(`/api/v1/articles/${publishedSlug}`);
    const raw = await res.text();

    expect(raw).not.toContain("INTERNAL EVIDENCE NOTE");
    expect(raw).not.toContain("INTERNAL EVALUATION REASON");
    expect(raw).not.toContain("sourceIndependenceGroup");
    expect(raw).not.toContain("evaluationReason");
  });

  it("returns 404 for draft, unpublished, and retracted articles (FR-WEB-014)", async () => {
    expect((await request(`/api/v1/articles/${draftSlug}`)).status).toBe(404);
    expect((await request(`/api/v1/articles/${retractedSlug}`)).status).toBe(404);
    expect((await request("/api/v1/articles/does-not-exist")).status).toBe(404);
  });

  it("excludes drafts and retracted articles from every listing endpoint", async () => {
    const paths = [
      "/api/v1/articles?pageSize=50",
      "/api/v1/transfers?pageSize=50",
      "/api/v1/teams/arsenal/articles?pageSize=50",
      "/api/v1/categories/transfers/articles?pageSize=50",
      "/api/v1/search?q=article&pageSize=50",
      "/api/v1/search?q=Liverpool&pageSize=50",
      "/api/v1/search?q=Chelsea&pageSize=50",
    ];

    for (const path of paths) {
      const res = await request(path);
      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(raw).not.toContain(draftSlug);
      expect(raw).not.toContain(retractedSlug);
    }
  });

  it("lists published articles with pagination and filters", async () => {
    const res = await request("/api/v1/articles?category=transfers&pageSize=50");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      articles: Array<{ slug: string; publishedAt: string }>;
      pagination: { page: number; pageSize: number; total: number };
    };

    expect(body.articles.some((article) => article.slug === publishedSlug)).toBe(true);
    expect(body.pagination.pageSize).toBe(50);
    expect(body.articles.every((article) => article.publishedAt !== null)).toBe(true);
  });

  it("lists transfer news on the transfers page", async () => {
    const res = await request("/api/v1/transfers?pageSize=50");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      articles: Array<{ slug: string; primaryCategory: string }>;
    };

    expect(body.articles.some((article) => article.slug === publishedSlug)).toBe(true);
    expect(body.articles.every((article) => article.primaryCategory === "transfers")).toBe(true);
  });

  it("filters club pages by team slug and returns empty for an unknown club", async () => {
    const arsenal = await request("/api/v1/teams/arsenal/articles?pageSize=50");
    const arsenalBody = (await arsenal.json()) as { articles: Array<{ slug: string }> };
    expect(arsenalBody.articles.some((article) => article.slug === publishedSlug)).toBe(true);

    const unknown = await request("/api/v1/teams/not-a-real-club/articles");
    const unknownBody = (await unknown.json()) as {
      articles: unknown[];
      pagination: { total: number };
    };
    expect(unknownBody.articles).toHaveLength(0);
    expect(unknownBody.pagination.total).toBe(0);
  });

  it("searches published articles by full text", async () => {
    const res = await request("/api/v1/search?q=Zubimendi");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      query: string;
      articles: Array<{ slug: string }>;
    };
    expect(body.query).toBe("Zubimendi");
    expect(body.articles.some((article) => article.slug === publishedSlug)).toBe(true);

    const empty = await request("/api/v1/search?q=a");
    const emptyBody = (await empty.json()) as { articles: unknown[] };
    expect(emptyBody.articles).toHaveLength(0);
  });

  it("returns home page sections and category counts", async () => {
    const home = await request("/api/v1/home");
    expect(home.status).toBe(200);
    const homeBody = (await home.json()) as { lead: { slug: string } | null };
    expect(homeBody.lead).not.toBeNull();

    const categories = await request("/api/v1/categories");
    const categoriesBody = (await categories.json()) as {
      categories: Array<{ slug: string; articleCount: number }>;
    };
    const transfers = categoriesBody.categories.find((item) => item.slug === "transfers");
    expect(transfers?.articleCount).toBeGreaterThan(0);
  });

  it("exposes only published articles in the sitemap feed (FR-WEB-013)", async () => {
    const res = await request("/api/v1/sitemap");
    expect(res.status).toBe(200);
    const raw = await res.text();

    expect(raw).toContain(publishedSlug);
    expect(raw).not.toContain(draftSlug);
    expect(raw).not.toContain(retractedSlug);
  });

  it("serves related articles without leaking unpublished ones", async () => {
    const res = await request(`/api/v1/articles/${publishedSlug}/related`);
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain(draftSlug);
    expect(raw).not.toContain(retractedSlug);
  });

  it("requires authentication for every publishing and policy endpoint", async () => {
    expect((await request("/api/v1/admin/policies")).status).toBe(401);
    expect((await request("/api/v1/admin/policies/kill-switch", { method: "POST" })).status).toBe(
      401,
    );
    expect(
      (await request(`/api/v1/admin/reports/${publishedReportId}/retract`, { method: "POST" }))
        .status,
    ).toBe(401);
  });

  it("engages and releases the global kill switch with an audited reason", async () => {
    const noReason = await request("/api/v1/admin/policies/kill-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ engaged: true }),
    });
    expect(noReason.status).toBe(400);

    const engage = await request("/api/v1/admin/policies/kill-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ engaged: true, reason: "Suspected upstream source problem" }),
    });
    expect(engage.status).toBe(200);
    const engaged = (await engage.json()) as { globalKillSwitchEngaged: boolean };
    expect(engaged.globalKillSwitchEngaged).toBe(true);

    const release = await request("/api/v1/admin/policies/kill-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ engaged: false, reason: "Issue resolved" }),
    });
    const released = (await release.json()) as { globalKillSwitchEngaged: boolean };
    expect(released.globalKillSwitchEngaged).toBe(false);
  });

  it("retracts a published article and removes it from the public site (Flow E)", async () => {
    const before = await request(`/api/v1/articles/${publishedSlug}`);
    expect(before.status).toBe(200);

    const noReason = await request(`/api/v1/admin/reports/${publishedReportId}/retract`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ reason: "  " }),
    });
    expect(noReason.status).toBe(400);

    const res = await request(`/api/v1/admin/reports/${publishedReportId}/retract`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ reason: "The reported fee could not be substantiated" }),
    });
    expect(res.status).toBe(200);

    // The article is gone from the public site immediately.
    expect((await request(`/api/v1/articles/${publishedSlug}`)).status).toBe(404);

    const listing = await request("/api/v1/articles?pageSize=50");
    expect(await listing.text()).not.toContain(publishedSlug);

    const [publication] = await db
      .select()
      .from(publications)
      .where(eq(publications.reportId, publishedReportId))
      .limit(1);
    expect(publication?.status).toBe("UNPUBLISHED");
    expect(publication?.unpublishedAt).toBeInstanceOf(Date);
  });

  it("refuses to queue a correction for an article that is not published", async () => {
    const res = await request(`/api/v1/admin/reports/${retractedReportId}/correct`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        correctionReason: "Trying to correct a retracted article",
        body: BODY,
      }),
    });
    expect(res.status).toBe(400);
    expect(correctEnqueued).toHaveLength(0);
  });

  it("refuses a manual publish for a report that was never approved", async () => {
    const res = await request(`/api/v1/admin/reports/${retractedReportId}/publish`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(400);
    expect(publishEnqueued).toHaveLength(0);
  });

  describe("Phase 9 — cache headers", () => {
    it("lets a shared cache hold public article data", async () => {
      for (const path of ["/api/v1/home", "/api/v1/articles", "/api/v1/transfers"]) {
        const res = await request(path);
        const header = res.headers.get("cache-control") ?? "";
        expect(header, path).toMatch(/^public, s-maxage=\d+, stale-while-revalidate=\d+$/);
      }
    });

    it("never caches an admin response", async () => {
      // Drafts, evidence notes and queue state must not sit in a shared cache.
      for (const path of ["/api/v1/admin/reports", "/api/v1/admin/sources"]) {
        const res = await request(path, { headers: { Cookie: sessionCookie } });
        expect(res.headers.get("cache-control"), path).toBe("no-store");
      }
    });

    it("never caches health or search", async () => {
      // A cached health check is useless to a load balancer, and the search query space is
      // unbounded, so each distinct phrase would pin its own entry.
      expect((await request("/api/v1/health")).headers.get("cache-control")).toBe("no-store");
      expect((await request("/api/v1/search?q=arsenal")).headers.get("cache-control")).toBe(
        "no-store",
      );
    });
  });

  describe("Phase 9 — fixtures", () => {
    const externalId = `public-test-${Date.now()}`;

    afterAll(async () => {
      await db.delete(fixtures).where(eq(fixtures.externalId, externalId));
    });

    it("answers with empty lists when no fixture data has been synced", async () => {
      const res = await request("/api/v1/fixtures");
      expect(res.status).toBe(200);

      const body = (await res.json()) as { upcoming: unknown[]; results: unknown[] };
      expect(Array.isArray(body.upcoming)).toBe(true);
      expect(Array.isArray(body.results)).toBe(true);
    });

    it("serves a stored fixture with its club slugs resolved", async () => {
      const [arsenal] = await db
        .select({ id: teams.id })
        .from(teams)
        .where(eq(teams.slug, "arsenal"))
        .limit(1);

      await db.insert(fixtures).values({
        externalId,
        competition: "Premier League",
        competitionCode: "PL",
        kickoffAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1_000),
        status: "TIMED",
        homeTeamId: arsenal?.id ?? null,
        homeTeamName: "Arsenal",
        awayTeamName: "Brentford",
      });

      const res = await request("/api/v1/fixtures");
      const body = (await res.json()) as {
        upcoming: Array<{ id: string; homeTeamSlug: string | null; awayTeamSlug: string | null }>;
      };

      const match = body.upcoming.find((entry) => entry.homeTeamSlug === "arsenal");
      expect(match).toBeDefined();
      // An unmonitored opponent stays unlinked rather than being guessed at.
      expect(match?.awayTeamSlug).toBeNull();
    });

    it("serves a club's next fixture on its own endpoint", async () => {
      const res = await request("/api/v1/teams/arsenal/fixtures");
      expect(res.status).toBe(200);

      const body = (await res.json()) as { next: { homeTeamName: string } | null };
      expect(body.next?.homeTeamName).toBe("Arsenal");
    });

    it("answers for a club that does not exist without failing", async () => {
      const res = await request("/api/v1/teams/not-a-club/fixtures");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ next: null, last: null });
    });
  });
});
