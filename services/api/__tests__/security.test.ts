import {
  adminAuditLogs,
  createDb,
  eq,
  inArray,
  processingJobs,
  seedReferenceData,
  sources,
  user,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../src/app";

const { db, client } = createDb();
const testAdminEmail = `security-admin-${Date.now()}@football-reporter.local`;
const testPassword = "TestPassword123!";

// SSRF protection is on in this app, unlike the fixtures that opt out of it.
const testApp = createApiApp({
  db,
  sourceCollectEnqueuer: { async enqueue() {} },
  reportPublishEnqueuer: {
    async enqueuePublish() {},
    async enqueueCorrection() {},
  },
});

async function request(path: string, init: RequestInit = {}) {
  return testApp.handle(new Request(`http://localhost${path}`, init));
}

/** One failed login from a fixed address, for the rate-limit check. */
function attemptBadLogin() {
  return request("/api/v1/admin/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.77" },
    body: JSON.stringify({ email: testAdminEmail, password: "WrongPassword123!" }),
  });
}

const createdSourceIds: string[] = [];
let sessionCookie = "";

describe("Security controls", () => {
  beforeAll(async () => {
    await seedReferenceData(db);

    const signUpRes = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testAdminEmail,
        password: testPassword,
        name: "Security Admin",
      }),
    });
    expect(signUpRes.status).toBe(200);

    const loginRes = await request("/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1" },
      body: JSON.stringify({ email: testAdminEmail, password: testPassword }),
    });
    sessionCookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    expect(sessionCookie).toBeTruthy();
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
    if (createdSourceIds.length > 0) {
      await db.delete(sources).where(inArray(sources.id, createdSourceIds));
    }
    if (testUser) {
      await db.delete(user).where(eq(user.id, testUser.id));
    }
    await client.end();
  });

  it("requires an administrator session on every admin endpoint (NFR-SEC-003)", async () => {
    const guarded: Array<[string, string]> = [
      ["GET", "/api/v1/admin/operations"],
      ["GET", "/api/v1/admin/jobs"],
      ["GET", "/api/v1/admin/source-health"],
      ["GET", "/api/v1/admin/sources"],
      ["GET", "/api/v1/admin/news-items"],
      ["GET", "/api/v1/admin/stories"],
      ["GET", "/api/v1/admin/reports"],
      ["GET", "/api/v1/admin/policies"],
      ["GET", "/api/v1/admin/teams"],
      ["POST", "/api/v1/admin/policies/kill-switch"],
    ];

    for (const [method, path] of guarded) {
      const res = await request(path, { method });
      expect([401, 403].includes(res.status), `${method} ${path} returned ${res.status}`).toBe(
        true,
      );
    }
  });

  it("rejects a forged session cookie", async () => {
    const res = await request("/api/v1/admin/operations", {
      headers: { Cookie: "better-auth.session_token=forged-token-value" },
    });
    expect([401, 403]).toContain(res.status);
  });

  it("rate limits repeated failed logins (NFR-SEC-006)", async () => {
    let limited = false;
    // The limiter allows 15 requests a minute per address.
    for (let i = 0; i < 20 && !limited; i += 1) {
      const res = await attemptBadLogin();
      if (res.status === 429) {
        limited = true;
      }
    }

    expect(limited).toBe(true);
  });

  it("blocks private and loopback source URLs (SSRF)", async () => {
    const blocked = [
      "http://localhost:8080/feed.xml",
      "http://127.0.0.1/feed.xml",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.5/feed.xml",
      "http://192.168.1.10/feed.xml",
      "http://[::1]/feed.xml",
    ];

    for (const endpointUrl of blocked) {
      const res = await request("/api/v1/admin/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: sessionCookie },
        body: JSON.stringify({
          name: "SSRF probe",
          baseUrl: endpointUrl,
          sourceType: "rss",
          endpointUrl,
          reliabilityLevel: "medium",
          licenseType: "public_rss",
        }),
      });

      expect(res.status, `${endpointUrl} was not blocked`).toBe(400);
    }

    const stored = await db
      .select({ id: sources.id, endpointUrl: sources.endpointUrl })
      .from(sources);
    expect(stored.some((row) => row.endpointUrl.includes("169.254.169.254"))).toBe(false);
  });

  it("rejects non-http source protocols", async () => {
    for (const endpointUrl of ["file:///etc/passwd", "gopher://example.com/feed"]) {
      const res = await request("/api/v1/admin/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: sessionCookie },
        body: JSON.stringify({
          name: "Protocol probe",
          baseUrl: "https://example.com",
          sourceType: "rss",
          endpointUrl,
          reliabilityLevel: "medium",
          licenseType: "public_rss",
        }),
      });
      expect(res.status, `${endpointUrl} was accepted`).toBe(400);
    }
  });

  it("rejects malformed input rather than storing it (NFR-SEC-004)", async () => {
    const res = await request("/api/v1/admin/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        name: "",
        baseUrl: "not a url",
        sourceType: "carrier-pigeon",
        endpointUrl: "also not a url",
        reliabilityLevel: "impeccable",
      }),
    });

    expect(res.status).toBe(400);
  });

  it("records administrative actions in the audit log (NFR-SEC-007)", async () => {
    const res = await request("/api/v1/admin/policies/kill-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ engaged: false, reason: "Security suite audit check" }),
    });
    expect(res.status).toBe(200);

    const [testUser] = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, testAdminEmail))
      .limit(1);

    const entries = await db
      .select()
      .from(adminAuditLogs)
      .where(eq(adminAuditLogs.userId, testUser?.id as string));

    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((entry) => entry.action.startsWith("policy."))).toBe(true);
  });

  it("never returns secrets or credentials in an API response (NFR-SEC-008)", async () => {
    const paths = [
      "/api/v1/health",
      "/api/v1/articles",
      "/api/v1/admin/operations",
      "/api/v1/admin/sources",
      "/api/v1/admin/policies",
    ];

    const forbidden = [
      "BETTER_AUTH_SECRET",
      "GEMINI_API_KEY",
      "OPENAI_API_KEY",
      "DATABASE_URL",
      "passwordHash",
      "password_hash",
      testPassword,
    ];

    for (const path of paths) {
      const res = await request(path, { headers: { Cookie: sessionCookie } });
      const raw = await res.text();
      for (const secret of forbidden) {
        expect(raw.includes(secret), `${path} leaked ${secret}`).toBe(false);
      }
    }
  });

  it("refuses to retry a job that is not retryable (FR-OPS-006)", async () => {
    const [completed] = await db
      .insert(processingJobs)
      .values({
        jobType: "source.collect",
        idempotencyKey: `security:${Date.now()}`,
        payload: { sourceId: "00000000-0000-0000-0000-000000000000" },
        status: "COMPLETED",
      })
      .returning({ id: processingJobs.id });

    const res = await request(`/api/v1/admin/jobs/${completed?.id}/retry`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(400);

    const missing = await request("/api/v1/admin/jobs/00000000-0000-0000-0000-000000000000/retry", {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    expect(missing.status).toBe(404);

    await db.delete(processingJobs).where(eq(processingJobs.id, completed?.id as string));
  });

  it("reports source health without exposing credential references", async () => {
    const res = await request("/api/v1/admin/source-health", {
      headers: { Cookie: sessionCookie },
    });
    expect(res.status).toBe(200);

    const raw = await res.text();
    expect(raw).not.toContain("credentialReference");
    expect(raw).not.toContain("credential_reference");
  });
});
