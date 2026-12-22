import {
  adminAuditLogs,
  createDb,
  eq,
  evidence,
  inArray,
  newsItems,
  sources,
  stories,
  storyEntities,
  storyNewsItems,
  user,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../src/app";

const { db, client } = createDb();
const testAdminEmail = `stories-admin-${Date.now()}@football-reporter.local`;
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
let storyAId = "";
let storyBId = "";
let itemAId = "";
let itemA2Id = "";
let itemBId = "";

async function insertStory(title: string, slug: string) {
  const [row] = await db
    .insert(stories)
    .values({
      title,
      slug,
      summary: `${title} summary`,
      primaryCategory: "transfers",
      storyType: "transfer",
      transferStage: "negotiations",
      importanceScore: "42.00",
      verificationStatus: "moderate",
      processingStatus: "PROCESSING",
    })
    .returning({ id: stories.id });
  if (!row) {
    throw new Error("Failed to insert test story");
  }
  createdStoryIds.push(row.id);
  return row.id;
}

async function insertNewsItem(sourceId: string, title: string, url: string) {
  const [row] = await db
    .insert(newsItems)
    .values({
      sourceId,
      originalUrl: url,
      canonicalUrl: url,
      originalTitle: title,
      permittedExcerpt: `${title} excerpt`,
      contentHash: `hash-${url}`,
      normalizedContentHash: `nhash-${url}`,
      processingStatus: "LINKED_TO_STORY",
    })
    .returning({ id: newsItems.id });
  if (!row) {
    throw new Error("Failed to insert test news item");
  }
  return row.id;
}

describe("Phase 3 admin stories & evidence API", () => {
  beforeAll(async () => {
    const signUpRes = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testAdminEmail,
        password: testPassword,
        name: "Stories Admin",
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

    const suffix = `${Date.now()}`;
    const [sourceRow] = await db
      .insert(sources)
      .values({
        name: `Stories Source ${suffix}`,
        baseUrl: "https://stories.example.com",
        sourceType: "rss",
        endpointUrl: `https://stories.example.com/feed-${suffix}.xml`,
        reliabilityLevel: "high",
        licenseType: "public_rss",
      })
      .returning({ id: sources.id });
    if (!sourceRow) {
      throw new Error("Failed to insert test source");
    }
    createdSourceIds.push(sourceRow.id);

    storyAId = await insertStory(`Story A ${suffix}`, `story-a-${suffix}`);
    storyBId = await insertStory(`Story B ${suffix}`, `story-b-${suffix}`);

    itemAId = await insertNewsItem(
      sourceRow.id,
      `Item A ${suffix}`,
      `https://s.example.com/a-${suffix}`,
    );
    itemA2Id = await insertNewsItem(
      sourceRow.id,
      `Item A2 ${suffix}`,
      `https://s.example.com/a2-${suffix}`,
    );
    itemBId = await insertNewsItem(
      sourceRow.id,
      `Item B ${suffix}`,
      `https://s.example.com/b-${suffix}`,
    );

    await db.insert(storyNewsItems).values([
      { storyId: storyAId, newsItemId: itemAId, relationshipType: "primary" },
      { storyId: storyAId, newsItemId: itemA2Id, relationshipType: "supporting" },
      { storyId: storyBId, newsItemId: itemBId, relationshipType: "primary" },
    ]);

    await db.insert(evidence).values([
      {
        storyId: storyAId,
        newsItemId: itemAId,
        claimText: "Claim backed by the first outlet.",
        evidenceLevel: "strong",
        sourceIndependenceGroup: "source:outlet-a",
        confidence: "0.800",
        evaluationReason: "First-hand reporting.",
      },
      {
        storyId: storyBId,
        newsItemId: itemBId,
        claimText: "Claim backed by a second outlet.",
        evidenceLevel: "strong",
        sourceIndependenceGroup: "source:outlet-b",
        confidence: "0.800",
        evaluationReason: "First-hand reporting.",
      },
    ]);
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

  it("rejects unauthenticated access to story endpoints", async () => {
    expect((await request("/api/v1/admin/stories")).status).toBe(401);
    expect((await request(`/api/v1/admin/stories/${storyAId}`)).status).toBe(401);

    const mergeRes = await request(`/api/v1/admin/stories/${storyAId}/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetStoryId: storyBId }),
    });
    expect(mergeRes.status).toBe(401);
  });

  it("never exposes stories or evidence on public routes", async () => {
    for (const path of ["/api/v1/stories", `/api/v1/stories/${storyAId}`, "/api/v1/evidence"]) {
      expect((await request(path)).status).toBe(404);
    }
  });

  it("lists stories with filters and pagination", async () => {
    const res = await request("/api/v1/admin/stories?processingStatus=PROCESSING&pageSize=50", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      stories: Array<{ id: string; newsItemCount: number; evidenceCount: number }>;
      pagination: { page: number; pageSize: number; total: number };
    };

    const storyA = body.stories.find((story) => story.id === storyAId);
    expect(storyA?.newsItemCount).toBe(2);
    expect(storyA?.evidenceCount).toBe(1);
    expect(body.pagination.pageSize).toBe(50);
  });

  it("returns the evidence inspector payload for one story", async () => {
    const res = await request(`/api/v1/admin/stories/${storyAId}`, {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      story: { id: string };
      newsItems: Array<{ id: string; sourceName: string }>;
      evidence: Array<{ sourceIndependenceGroup: string }>;
      verification: { verificationStatus: string; independentSourceCount: number };
    };

    expect(body.story.id).toBe(storyAId);
    expect(body.newsItems).toHaveLength(2);
    expect(body.evidence).toHaveLength(1);
    // One independent group backing a single strong claim is not corroboration.
    expect(body.verification.independentSourceCount).toBe(1);
    expect(body.verification.verificationStatus).toBe("moderate");
  });

  it("returns 404 for an unknown story id", async () => {
    const res = await request("/api/v1/admin/stories/11111111-1111-4111-8111-111111111111", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(404);
  });

  it("splits selected news items into a new story (FR-STORY-006)", async () => {
    const res = await request(`/api/v1/admin/stories/${storyAId}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ newsItemIds: [itemA2Id], title: "Split story headline" }),
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      newStoryId: string;
      sourceStory: { newsItems: Array<{ id: string }> };
    };
    createdStoryIds.push(body.newStoryId);

    expect(body.sourceStory.newsItems.map((item) => item.id)).toEqual([itemAId]);

    const movedLinks = await db
      .select()
      .from(storyNewsItems)
      .where(eq(storyNewsItems.storyId, body.newStoryId));
    expect(movedLinks.map((link) => link.newsItemId)).toEqual([itemA2Id]);
  });

  it("refuses to split out every news item of a story", async () => {
    const res = await request(`/api/v1/admin/stories/${storyAId}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ newsItemIds: [itemAId] }),
    });
    expect(res.status).toBe(400);
  });

  it("refuses to split out a news item that belongs to another story", async () => {
    const res = await request(`/api/v1/admin/stories/${storyAId}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ newsItemIds: [itemBId] }),
    });
    expect(res.status).toBe(400);
  });

  it("merges one story into another and recomputes corroboration (FR-STORY-005)", async () => {
    const res = await request(`/api/v1/admin/stories/${storyBId}/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ targetStoryId: storyAId }),
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      target: {
        newsItems: Array<{ id: string }>;
        evidence: Array<{ id: string }>;
        verification: { verificationStatus: string; independentSourceCount: number };
      };
    };

    expect(body.target.newsItems.map((item) => item.id).toSorted()).toEqual(
      [itemAId, itemBId].toSorted(),
    );
    // Two genuinely independent groups now corroborate the same story.
    expect(body.target.verification.independentSourceCount).toBe(2);
    expect(body.target.verification.verificationStatus).toBe("strong");

    const [merged] = await db.select().from(stories).where(eq(stories.id, storyBId)).limit(1);
    expect(merged?.processingStatus).toBe("MERGED");

    const leftoverEvidence = await db.select().from(evidence).where(eq(evidence.storyId, storyBId));
    expect(leftoverEvidence).toHaveLength(0);

    const leftoverEntities = await db
      .select()
      .from(storyEntities)
      .where(eq(storyEntities.storyId, storyBId));
    expect(leftoverEntities).toHaveLength(0);
  });

  it("refuses to merge a story into itself and to re-merge a merged story", async () => {
    const selfRes = await request(`/api/v1/admin/stories/${storyAId}/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ targetStoryId: storyAId }),
    });
    expect(selfRes.status).toBe(400);

    const reMergeRes = await request(`/api/v1/admin/stories/${storyBId}/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ targetStoryId: storyAId }),
    });
    expect(reMergeRes.status).toBe(409);
  });

  it("records merge and split actions in the admin audit log", async () => {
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
    expect(actions).toContain("story.merge");
    expect(actions).toContain("story.split");
  });
});
