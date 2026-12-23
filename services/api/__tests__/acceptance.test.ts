import { BIG_SIX_CLUBS, PUBLICATION_PLATFORMS } from "@football-reporter/core";
import {
  adminAuditLogs,
  createDb,
  eq,
  inArray,
  seedReferenceData,
  sources,
  teamAliases,
  teams,
  user,
} from "@football-reporter/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../src/app";

/**
 * V1 acceptance criteria (SRS §14.4) that no other suite exercises.
 *
 * Collection, deduplication, story grouping, evidence traceability, transfer stages,
 * AI schema validation, holding weak evidence, automatic publication and duplicate-publication
 * prevention are covered by the worker suites; browsing and retraction by the public API suite.
 */

const { db, client } = createDb();
const testAdminEmail = `acceptance-admin-${Date.now()}@football-reporter.local`;
const testPassword = "TestPassword123!";

const testApp = createApiApp({
  db,
  allowLocalhostSources: true,
  sourceCollectEnqueuer: { async enqueue() {} },
  reportPublishEnqueuer: {
    async enqueuePublish() {},
    async enqueueCorrection() {},
  },
});

async function request(path: string, init: RequestInit = {}) {
  return testApp.handle(new Request(`http://localhost${path}`, init));
}

const createdSourceIds: string[] = [];
const createdTeamIds: string[] = [];
let sessionCookie = "";

interface TeamRow {
  id: string;
  name: string;
  slug: string;
  shortName: string;
  isMonitored: boolean;
  aliases: Array<{ id: string; alias: string }>;
}

describe("V1 acceptance criteria", () => {
  beforeAll(async () => {
    await seedReferenceData(db);

    const signUpRes = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testAdminEmail,
        password: testPassword,
        name: "Acceptance Admin",
      }),
    });
    expect(signUpRes.status).toBe(200);

    const loginRes = await request("/api/v1/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.3" },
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
    if (createdTeamIds.length > 0) {
      await db.delete(teams).where(inArray(teams.id, createdTeamIds));
    }
    if (testUser) {
      await db.delete(user).where(eq(user.id, testUser.id));
    }
    await client.end();
  });

  it("ships the six initial clubs, monitored, with aliases", async () => {
    const res = await request("/api/v1/admin/teams", { headers: { Cookie: sessionCookie } });
    expect(res.status).toBe(200);

    const body = (await res.json()) as { teams: TeamRow[] };
    const bySlug = new Map(body.teams.map((team) => [team.slug, team]));

    for (const club of BIG_SIX_CLUBS) {
      const team = bySlug.get(club.slug);
      expect(team, `${club.name} is not configured`).toBeTruthy();
      expect(team?.name).toBe(club.name);
      expect(team?.shortName).toBe(club.shortName);
      expect(team?.isMonitored).toBe(true);
      // Aliases are what the classifier matches feed text against.
      expect(team?.aliases.length ?? 0).toBeGreaterThan(0);
    }

    // The public endpoint shows the same six clubs to readers.
    const publicRes = await request("/api/v1/teams");
    const publicBody = (await publicRes.json()) as { teams: Array<{ slug: string }> };
    for (const club of BIG_SIX_CLUBS) {
      expect(publicBody.teams.some((team) => team.slug === club.slug)).toBe(true);
    }
  });

  it("lets an administrator configure a club's details, monitoring and aliases", async () => {
    const teamsRes = await request("/api/v1/admin/teams", { headers: { Cookie: sessionCookie } });
    const { teams: allTeams } = (await teamsRes.json()) as { teams: TeamRow[] };
    const arsenal = allTeams.find((team) => team.slug === "arsenal");
    expect(arsenal).toBeTruthy();

    const aliasValue = `Acceptance Gunners ${Date.now()}`;
    const addAlias = await request(`/api/v1/admin/teams/${arsenal?.id}/aliases`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ alias: aliasValue }),
    });
    expect(addAlias.status).toBe(200);

    const added = (await addAlias.json()) as { alias: { id: string } };

    const afterAdd = await request("/api/v1/admin/teams", { headers: { Cookie: sessionCookie } });
    const addedBody = (await afterAdd.json()) as { teams: TeamRow[] };
    expect(
      addedBody.teams
        .find((team) => team.slug === "arsenal")
        ?.aliases.some((alias) => alias.alias.toLowerCase() === aliasValue.toLowerCase()),
    ).toBe(true);

    // Monitoring can be turned off and back on without touching the database by hand.
    const unmonitor = await request(`/api/v1/admin/teams/${arsenal?.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ isMonitored: false }),
    });
    expect(unmonitor.status).toBe(200);

    const hidden = await request("/api/v1/teams");
    const hiddenBody = (await hidden.json()) as { teams: Array<{ slug: string }> };
    expect(hiddenBody.teams.some((team) => team.slug === "arsenal")).toBe(false);

    const remonitor = await request(`/api/v1/admin/teams/${arsenal?.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ isMonitored: true }),
    });
    expect(remonitor.status).toBe(200);

    const restored = await request("/api/v1/teams");
    const restoredBody = (await restored.json()) as { teams: Array<{ slug: string }> };
    expect(restoredBody.teams.some((team) => team.slug === "arsenal")).toBe(true);

    await request(`/api/v1/admin/teams/${arsenal?.id}/aliases/${added.alias.id}`, {
      method: "DELETE",
      headers: { Cookie: sessionCookie },
    });
    await db.delete(teamAliases).where(eq(teamAliases.alias, aliasValue.toLowerCase()));
  });

  it("adds a source and then deactivates it so it stops being collected", async () => {
    const stamp = Date.now();
    const createRes = await request("/api/v1/admin/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({
        name: `Acceptance Feed ${stamp}`,
        baseUrl: "https://acceptance.example.com",
        sourceType: "rss",
        endpointUrl: `https://acceptance.example.com/feed-${stamp}.xml`,
        reliabilityLevel: "high",
        licenseType: "public_rss",
      }),
    });
    expect(createRes.status).toBe(200);

    const { source } = (await createRes.json()) as { source: { id: string; isActive: boolean } };
    createdSourceIds.push(source.id);
    expect(source.isActive).toBe(true);

    const deactivate = await request(`/api/v1/admin/sources/${source.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ isActive: false }),
    });
    expect(deactivate.status).toBe(200);

    const [stored] = await db.select().from(sources).where(eq(sources.id, source.id)).limit(1);
    expect(stored?.isActive).toBe(false);

    // Deactivating keeps the record and its history; it does not delete the source.
    const detail = await request(`/api/v1/admin/sources/${source.id}`, {
      headers: { Cookie: sessionCookie },
    });
    expect(detail.status).toBe(200);

    const reactivate = await request(`/api/v1/admin/sources/${source.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ isActive: true }),
    });
    expect(reactivate.status).toBe(200);

    const [reactivated] = await db.select().from(sources).where(eq(sources.id, source.id)).limit(1);
    expect(reactivated?.isActive).toBe(true);
  });

  it("publishes to the website only — there is no social platform in V1", async () => {
    expect([...PUBLICATION_PLATFORMS]).toEqual(["website"]);

    // Nothing in the API advertises a second publishing target.
    const root = await request("/");
    const rootBody = await root.text();
    expect(rootBody.toLowerCase()).not.toContain("twitter");

    const policies = await request("/api/v1/admin/policies", {
      headers: { Cookie: sessionCookie },
    });
    const policiesBody = await policies.text();
    expect(policiesBody.toLowerCase()).not.toContain("twitter");
  });
});
