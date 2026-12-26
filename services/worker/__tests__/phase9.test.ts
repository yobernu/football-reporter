import { tagsForArticle } from "@football-reporter/core";
import {
  createDb,
  eq,
  fixtures,
  inArray,
  seedReferenceData,
  teams,
} from "@football-reporter/database";
import type { FixtureRecord } from "@football-reporter/news-sources";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { revalidateArticle, revalidateReport } from "../src/jobs/revalidate-site";
import { syncFixtures, teamLookupKeys } from "../src/jobs/sync-fixtures";

const { db, client } = createDb();
const createdFixtureIds: string[] = [];

function fixtureRecord(overrides: Partial<FixtureRecord> = {}): FixtureRecord {
  return {
    externalId: `test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    competition: "Premier League",
    competitionCode: "PL",
    season: "2026",
    matchday: 19,
    kickoffAt: new Date("2027-01-02T15:00:00Z"),
    status: "TIMED",
    homeTeamName: "Arsenal FC",
    awayTeamName: "Brentford",
    homeScore: null,
    awayScore: null,
    venue: "Emirates Stadium",
    ...overrides,
  };
}

/** A provider stub that reports configured and returns exactly what the test hands it. */
function stubProvider(records: FixtureRecord[]) {
  return {
    isConfigured: () => true,
    fetchFixtures: async () => records,
  };
}

async function readFixture(externalId: string) {
  const [row] = await db
    .select()
    .from(fixtures)
    .where(eq(fixtures.externalId, externalId))
    .limit(1);
  return row ?? null;
}

describe("Phase 9 — fixtures", () => {
  beforeAll(async () => {
    await seedReferenceData(db);
  });

  afterAll(async () => {
    if (createdFixtureIds.length > 0) {
      await db.delete(fixtures).where(inArray(fixtures.externalId, createdFixtureIds));
    }
    await client.end();
  });

  it("stays off when no API key is configured", async () => {
    const originalKey = process.env.FOOTBALL_DATA_API_KEY;
    delete process.env.FOOTBALL_DATA_API_KEY;

    try {
      const result = await syncFixtures(db, {
        provider: { isConfigured: () => false, fetchFixtures: async () => [] },
      });

      // Not configured is a normal state, not an error: the whole feature is optional.
      expect(result.skipped).toBe(true);
      expect(result.skipReason).toMatch(/FOOTBALL_DATA_API_KEY/);
      expect(result.upserted).toBe(0);
    } finally {
      if (originalKey !== undefined) {
        process.env.FOOTBALL_DATA_API_KEY = originalKey;
      }
    }
  });

  it("stores a fixture and links the clubs it recognises", async () => {
    const record = fixtureRecord();
    createdFixtureIds.push(record.externalId);

    const result = await syncFixtures(db, { provider: stubProvider([record]) });
    expect(result.skipped).toBe(false);
    expect(result.upserted).toBe(1);

    const row = await readFixture(record.externalId);
    const [arsenal] = await db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.slug, "arsenal"))
      .limit(1);

    expect(row?.homeTeamId).toBe(arsenal?.id);
    // Brentford is not a club we monitor, so it is stored by name and left unlinked rather
    // than guessed at — a wrong link would put another club's match on a club page.
    expect(row?.awayTeamId).toBeNull();
    expect(row?.awayTeamName).toBe("Brentford");
  });

  it("updates an existing match in place when it is re-synced", async () => {
    const record = fixtureRecord({ homeTeamName: "Chelsea FC", awayTeamName: "Liverpool FC" });
    createdFixtureIds.push(record.externalId);

    await syncFixtures(db, { provider: stubProvider([record]) });
    const before = await readFixture(record.externalId);
    expect(before?.status).toBe("TIMED");
    expect(before?.homeScore).toBeNull();

    await syncFixtures(db, {
      provider: stubProvider([{ ...record, status: "FINISHED", homeScore: 3, awayScore: 1 }]),
    });

    const after = await readFixture(record.externalId);
    expect(after?.id).toBe(before?.id);
    expect(after?.status).toBe("FINISHED");
    expect(after?.homeScore).toBe(3);
    expect(after?.awayScore).toBe(1);

    const all = await db
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(eq(fixtures.externalId, record.externalId));
    expect(all).toHaveLength(1);
  });

  it("resolves a club through its aliases, not just its full name", async () => {
    const record = fixtureRecord({ homeTeamName: "Spurs", awayTeamName: "Man Utd" });
    createdFixtureIds.push(record.externalId);

    await syncFixtures(db, { provider: stubProvider([record]) });
    const row = await readFixture(record.externalId);

    const [spurs] = await db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.slug, "tottenham-hotspur"))
      .limit(1);
    const [united] = await db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.slug, "manchester-united"))
      .limit(1);

    expect(row?.homeTeamId).toBe(spurs?.id);
    expect(row?.awayTeamId).toBe(united?.id);
  });

  it("strips the club suffixes providers add before looking a name up", () => {
    expect(teamLookupKeys("Arsenal FC")).toContain("arsenal");
    expect(teamLookupKeys("Liverpool FC")).toContain("liverpool");
    expect(teamLookupKeys("Arsenal")).toEqual(["arsenal"]);
  });

  it("reports a provider failure instead of silently storing nothing", async () => {
    await expect(
      syncFixtures(db, {
        provider: {
          isConfigured: () => true,
          fetchFixtures: async () => {
            throw new Error("HTTP 429");
          },
        },
      }),
    ).rejects.toThrow(/429/);
  });
});

describe("Phase 9 — reader cache invalidation", () => {
  it("purges the article, its category, its clubs and the front page", async () => {
    const calls: Array<{ url: string; body: unknown; secret: string | undefined }> = [];

    const result = await revalidateArticle(
      { slug: "arsenal-sign-a-defender", category: "transfers", teamSlugs: ["arsenal"] },
      {
        siteUrl: "https://news.example.com",
        secret: "s3cret",
        fetchFn: (async (url: string, init: RequestInit) => {
          const headers = init.headers as Record<string, string>;
          calls.push({
            url,
            body: JSON.parse(init.body as string),
            secret: headers["x-revalidate-secret"],
          });
          return new Response(JSON.stringify({ revalidated: [] }), { status: 200 });
        }) as unknown as typeof fetch,
      },
    );

    expect(result.ok).toBe(true);
    expect(calls[0]?.url).toBe("https://news.example.com/api/revalidate");
    expect(calls[0]?.secret).toBe("s3cret");

    const tags = (calls[0] as { body: { tags: string[] } }).body.tags;
    expect(tags).toEqual(
      expect.arrayContaining([
        "home",
        "articles",
        "article:arsenal-sign-a-defender",
        "category:transfers",
        "team:arsenal",
      ]),
    );
    // The worker and the web app must name identical strings or invalidation silently stops.
    expect(tags).toEqual(
      tagsForArticle({
        slug: "arsenal-sign-a-defender",
        category: "transfers",
        teamSlugs: ["arsenal"],
      }),
    );
  });

  it("does nothing, and reports so, when revalidation is not configured", async () => {
    let called = false;
    const result = await revalidateArticle(
      { slug: "unused" },
      {
        siteUrl: "",
        secret: "",
        fetchFn: (async () => {
          called = true;
          return new Response("", { status: 200 });
        }) as unknown as typeof fetch,
      },
    );

    expect(called).toBe(false);
    expect(result.attempted).toBe(false);
    expect(result.reason).toMatch(/not configured/);
  });

  it("survives a database failure while looking the report up", async () => {
    // publish-report runs this inside a try block whose catch marks the publication FAILED.
    // Throwing here would flip an article that is already live into a failed state.
    const brokenDb = {
      select: () => {
        throw new Error("connection terminated");
      },
    } as unknown as Parameters<typeof revalidateReport>[0];

    const result = await revalidateReport(brokenDb, "11111111-1111-4111-8111-111111111111");
    expect(result.attempted).toBe(false);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/connection terminated/);
  });

  it("reports a failed purge without throwing, so a committed publish still succeeds", async () => {
    const result = await revalidateArticle(
      { slug: "arsenal-sign-a-defender" },
      {
        siteUrl: "https://news.example.com",
        secret: "s3cret",
        fetchFn: (async () => {
          throw new Error("connection refused");
        }) as unknown as typeof fetch,
      },
    );

    expect(result.attempted).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/connection refused/);
  });
});
