import {
  adminAuditLogs,
  createDb,
  eq,
  processingJobs,
  sources,
  teams,
  user,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../src/app";

const { db, client } = createDb();
const testAdminEmail = `test-admin-${Date.now()}@football-reporter.local`;
const testPassword = "TestPassword123!";
const enqueuedPayloads: unknown[] = [];

const testApp = createApiApp({
  db,
  allowLocalhostSources: true,
  sourceCollectEnqueuer: {
    async enqueue(payload) {
      enqueuedPayloads.push(payload);
    },
  },
});

async function request(path: string, init: RequestInit = {}) {
  return testApp.handle(new Request(`http://localhost${path}`, init));
}

describe("API Phase 1 & Phase 2 integration", () => {
  let sessionCookie = "";
  let createdTeamId = "";
  let createdSourceId = "";

  beforeAll(async () => {
    const signUpRes = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testAdminEmail,
        password: testPassword,
        name: "Integration Admin",
      }),
    });
    expect(signUpRes.status).toBe(200);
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
    for (const payload of enqueuedPayloads as Array<{ processingJobId?: string }>) {
      if (payload.processingJobId) {
        await db.delete(processingJobs).where(eq(processingJobs.id, payload.processingJobId));
      }
    }
    if (createdSourceId) {
      await db.delete(sources).where(eq(sources.id, createdSourceId));
    }
    if (createdTeamId) {
      await db.delete(teams).where(eq(teams.id, createdTeamId));
    }
    if (testUser) {
      await db.delete(user).where(eq(user.id, testUser.id));
    }
    await client.end();
  });

  it("exposes root service info, public health, and 404 for unknown paths", async () => {
    const rootRes = await request("/");
    expect(rootRes.status).toBe(200);
    const rootBody = (await rootRes.json()) as { status: string };
    expect(rootBody.status).toBe("ok");

    const notFoundRes = await request("/api/v1/does-not-exist");
    expect(notFoundRes.status).toBe(404);
    const notFoundBody = (await notFoundRes.json()) as { error: { code: string } };
    expect(notFoundBody.error.code).toBe("NOT_FOUND");

    const healthRes = await request("/api/v1/health");
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as { status: string };
    expect(healthBody.status).toBe("ok");

    const teamsRes = await request("/api/v1/teams");
    expect(teamsRes.status).toBe(200);
    const teamsBody = (await teamsRes.json()) as { teams: Array<{ slug: string }> };
    expect(teamsBody.teams.some((t) => t.slug === "arsenal")).toBe(true);
  });

  it("rejects unauthenticated access to admin routes with CORS headers", async () => {
    const preflightRes = await request("/api/v1/admin/sources", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:31302",
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get("access-control-allow-origin")).toBe("http://localhost:31302");
    expect(preflightRes.headers.get("access-control-allow-credentials")).toBe("true");

    const res = await request("/api/v1/admin/sources", {
      headers: { Origin: "http://localhost:31302" },
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:31302");
  });

  it("authenticates admin with CORS headers and manages teams, sources, and collection triggers", async () => {
    const loginRes = await request("/api/v1/admin/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://127.0.0.1:31302",
      },
      body: JSON.stringify({ email: testAdminEmail, password: testPassword }),
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:31302");
    expect(loginRes.headers.get("access-control-allow-credentials")).toBe("true");
    const setCookie = loginRes.headers.get("set-cookie");
    expect(setCookie).toBeTruthy();
    sessionCookie = (setCookie ?? "").split(";")[0] ?? "";

    const teamSlug = `test-fc-${Date.now()}`;
    const createTeamRes = await request("/api/v1/admin/teams", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        name: `Test FC ${teamSlug}`,
        shortName: "TFC",
        country: "England",
        aliases: [`TFC ${teamSlug}`],
      }),
    });
    expect(createTeamRes.status).toBe(200);
    const teamJson = (await createTeamRes.json()) as { team: { id: string } };
    createdTeamId = teamJson.team.id;

    const createSourceRes = await request("/api/v1/admin/sources", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({
        name: "Test RSS Source",
        baseUrl: "https://example.com",
        sourceType: "rss",
        endpointUrl: `https://example.com/feed-${Date.now()}.xml`,
        reliabilityLevel: "high",
        licenseType: "public_rss",
      }),
    });
    expect(createSourceRes.status).toBe(200);
    const sourceJson = (await createSourceRes.json()) as { source: { id: string } };
    createdSourceId = sourceJson.source.id;

    const collectRes = await request(`/api/v1/admin/sources/${createdSourceId}/collect`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    expect(collectRes.status).toBe(200);
    expect(enqueuedPayloads).toHaveLength(1);

    const newsRes = await request("/api/v1/admin/news-items", {
      headers: { Cookie: sessionCookie },
    });
    expect(newsRes.status).toBe(200);
  });
});
