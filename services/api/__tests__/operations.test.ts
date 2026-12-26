import {
  adminAuditLogs,
  createDb,
  eq,
  inArray,
  processingJobs,
  seedReferenceData,
  sourceFetchLogs,
  sources,
  user,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../src/app";

const { db, client } = createDb();
const testAdminEmail = `ops-admin-${Date.now()}@football-reporter.local`;
const testPassword = "TestPassword123!";

const enqueued: Array<{ sourceId: string; processingJobId?: string }> = [];

const testApp = createApiApp({
  db,
  allowLocalhostSources: true,
  sourceCollectEnqueuer: {
    async enqueue(payload) {
      enqueued.push(payload);
    },
  },
  reportPublishEnqueuer: {
    async enqueuePublish() {},
    async enqueueCorrection() {},
  },
});

async function request(path: string, init: RequestInit = {}) {
  return testApp.handle(new Request(`http://localhost${path}`, init));
}

const createdSourceIds: string[] = [];
const createdJobIds: string[] = [];
let sessionCookie = "";
let healthySourceId = "";
let failingSourceId = "";
let failedJobId = "";

describe("Phase 6 operations console API", () => {
  beforeAll(async () => {
    await seedReferenceData(db);

    const signUpRes = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: testAdminEmail, password: testPassword, name: "Ops Admin" }),
    });
    expect(signUpRes.status).toBe(200);

    const loginRes = await request("/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.2" },
      body: JSON.stringify({ email: testAdminEmail, password: testPassword }),
    });
    sessionCookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

    const stamp = Date.now();
    const now = new Date();
    const anHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const [healthy] = await db
      .insert(sources)
      .values({
        name: `Healthy Ops Feed ${stamp}`,
        baseUrl: "https://healthy-ops.example.com",
        sourceType: "rss",
        endpointUrl: `https://healthy-ops.example.com/feed-${stamp}.xml`,
        reliabilityLevel: "high",
        licenseType: "public_rss",
        collectionIntervalSeconds: 900,
        lastSuccessAt: now,
      })
      .returning({ id: sources.id });
    healthySourceId = healthy?.id ?? "";
    createdSourceIds.push(healthySourceId);

    const [failing] = await db
      .insert(sources)
      .values({
        name: `Failing Ops Feed ${stamp}`,
        baseUrl: "https://failing-ops.example.com",
        sourceType: "rss",
        endpointUrl: `https://failing-ops.example.com/feed-${stamp}.xml`,
        reliabilityLevel: "medium",
        licenseType: "public_rss",
        collectionIntervalSeconds: 900,
        lastSuccessAt: anHourAgo,
        lastFailureAt: now,
      })
      .returning({ id: sources.id });
    failingSourceId = failing?.id ?? "";
    createdSourceIds.push(failingSourceId);

    await db.insert(sourceFetchLogs).values([
      {
        sourceId: healthySourceId,
        status: "SUCCESS",
        startedAt: now,
        completedAt: now,
        itemsFound: 4,
        itemsCreated: 2,
        httpStatus: 200,
      },
      {
        sourceId: failingSourceId,
        status: "FAILED",
        startedAt: now,
        completedAt: now,
        httpStatus: 503,
        errorMessage: "Upstream returned 503",
      },
    ]);

    const [job] = await db
      .insert(processingJobs)
      .values({
        jobType: "source.collect",
        idempotencyKey: `ops-test:${stamp}`,
        payload: { sourceId: failingSourceId, triggeredBy: "manual" },
        status: "FAILED",
        attempts: 3,
        maxAttempts: 3,
        lastError: "Upstream returned 503",
      })
      .returning({ id: processingJobs.id });
    failedJobId = job?.id ?? "";
    createdJobIds.push(failedJobId);
  });

  afterAll(async () => {
    const [testUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, testAdminEmail))
      .limit(1);

    if (createdJobIds.length > 0) {
      await db.delete(processingJobs).where(inArray(processingJobs.id, createdJobIds));
    }
    if (testUser) {
      await db.delete(adminAuditLogs).where(eq(adminAuditLogs.userId, testUser.id));
    }
    if (createdSourceIds.length > 0) {
      await db.delete(sources).where(inArray(sources.id, createdSourceIds));
    }
    if (testUser) {
      await db.delete(user).where(eq(user.id, testUser.id));
    }
    await client.end();
  });

  it("summarizes the pipeline in one call", async () => {
    const res = await request("/api/v1/admin/operations", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      summary: {
        sourcesTotal: number;
        sourcesActive: number;
        sourcesFailing: number;
        jobsFailed: number;
        killSwitchEngaged: boolean;
      };
    };

    expect(body.summary.sourcesTotal).toBeGreaterThanOrEqual(2);
    expect(body.summary.sourcesActive).toBeGreaterThanOrEqual(2);
    expect(body.summary.sourcesFailing).toBeGreaterThanOrEqual(1);
    expect(body.summary.jobsFailed).toBeGreaterThanOrEqual(1);
    expect(typeof body.summary.killSwitchEngaged).toBe("boolean");
  });

  it("lists failed jobs and marks which of them can be retried (FR-OPS-005)", async () => {
    const res = await request("/api/v1/admin/jobs?status=FAILED&pageSize=50", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      jobs: Array<{
        id: string;
        status: string;
        retryable: boolean;
        attemptsExhausted: boolean;
        lastError: string | null;
      }>;
      pagination: { total: number };
    };

    const job = body.jobs.find((entry) => entry.id === failedJobId);
    expect(job?.status).toBe("FAILED");
    expect(job?.retryable).toBe(true);
    expect(job?.attemptsExhausted).toBe(true);
    expect(job?.lastError).toContain("503");
    expect(body.jobs.every((entry) => entry.status === "FAILED")).toBe(true);
  });

  it("retries a failed job, resetting its attempts and re-queueing it (FR-OPS-006)", async () => {
    const before = enqueued.length;

    const res = await request(`/api/v1/admin/jobs/${failedJobId}/retry`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const [job] = await db
      .select()
      .from(processingJobs)
      .where(eq(processingJobs.id, failedJobId))
      .limit(1);

    expect(job?.status).toBe("PENDING");
    expect(job?.attempts).toBe(0);
    expect(job?.lastError).toBeNull();
    expect(job?.completedAt).toBeNull();

    expect(enqueued.length).toBe(before + 1);
    expect(enqueued.at(-1)?.sourceId).toBe(failingSourceId);
    expect(enqueued.at(-1)?.processingJobId).toBe(failedJobId);
  });

  it("classifies each source's health independently (FR-OPS-008)", async () => {
    const res = await request("/api/v1/admin/source-health", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      sources: Array<{
        id: string;
        health: string;
        failures24h: number;
        attempts24h: number;
        lastErrorMessage: string | null;
      }>;
    };

    const healthy = body.sources.find((entry) => entry.id === healthySourceId);
    const failing = body.sources.find((entry) => entry.id === failingSourceId);

    // One feed failing leaves the other reported as healthy.
    expect(healthy?.health).toBe("healthy");
    expect(healthy?.failures24h).toBe(0);
    expect(failing?.health).toBe("failing");
    expect(failing?.failures24h).toBe(1);
    expect(failing?.lastErrorMessage).toContain("503");
  });

  it("reports an inactive source as inactive rather than failing", async () => {
    await db.update(sources).set({ isActive: false }).where(eq(sources.id, failingSourceId));

    const res = await request("/api/v1/admin/source-health", {
      headers: { Cookie: sessionCookie },
    });
    const body = (await res.json()) as { sources: Array<{ id: string; health: string }> };
    expect(body.sources.find((entry) => entry.id === failingSourceId)?.health).toBe("inactive");

    await db.update(sources).set({ isActive: true }).where(eq(sources.id, failingSourceId));
  });

  it("validates the job listing query", async () => {
    const res = await request("/api/v1/admin/jobs?status=NOT_A_STATUS", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(400);
  });

  it("reports today's AI spend and queue backlog alongside the pipeline counts", async () => {
    const res = await request("/api/v1/admin/operations", {
      headers: { Cookie: sessionCookie },
    });
    const body = (await res.json()) as {
      summary: { queueBacklog: number; queueFailed: number };
      aiSpend: {
        todayUsd: number;
        dailyLimitUsd: number | null;
        budgetUsedFraction: number | null;
        runsToday: number;
        unpricedRunsToday: number;
      };
      queues: Array<{ queue: string; waiting: number }>;
    };

    expect(res.status).toBe(200);
    expect(typeof body.aiSpend.todayUsd).toBe("number");
    expect(typeof body.aiSpend.runsToday).toBe("number");
    expect(typeof body.summary.queueBacklog).toBe("number");
    expect(Array.isArray(body.queues)).toBe(true);

    // With no limit configured, the console must show "no limit" rather than a 0% bar, which
    // would read as the exact opposite of what it means.
    if (body.aiSpend.dailyLimitUsd === null) {
      expect(body.aiSpend.budgetUsedFraction).toBeNull();
    }
  });

  it("breaks AI usage down by task so an operator can see where the budget goes", async () => {
    const res = await request("/api/v1/admin/ai-usage", {
      headers: { Cookie: sessionCookie },
    });
    const body = (await res.json()) as {
      tasks: Array<{ taskType: string; runs: number; costUsd: number }>;
    };

    expect(res.status).toBe(200);
    expect(Array.isArray(body.tasks)).toBe(true);
  });

  it("requires an administrator session for AI usage", async () => {
    const res = await request("/api/v1/admin/ai-usage");
    expect(res.status).toBe(401);
  });

  // Kept inside this describe on purpose: its afterAll closes the shared postgres client, so a
  // sibling describe would see a dead database and a misleading 503.
  it("reports each dependency on the deep health check, and never how to reach it", async () => {
    const res = await request("/api/v1/health");
    const body = (await res.json()) as {
      status: string;
      dependencies: { database: boolean; redis: boolean };
    };

    expect(res.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.dependencies.database).toBe(true);
    expect(body.dependencies.redis).toBe(true);

    // NFR-SEC-008: a health body is not a secret-bearing surface.
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("postgres://");
    expect(serialized).not.toContain("redis://");
    expect(serialized).not.toMatch(/password/i);
  });
});
