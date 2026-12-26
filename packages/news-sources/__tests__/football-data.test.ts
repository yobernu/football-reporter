import { describe, expect, it } from "vitest";
import { FootballDataProvider, isFinished, readFootballDataApiKey, toFixtureRecord } from "../src";

const MATCH = {
  id: 497_921,
  utcDate: "2026-12-26T15:00:00Z",
  status: "FINISHED",
  matchday: 19,
  season: { startDate: "2026-08-14", endDate: "2027-05-23" },
  competition: { name: "Premier League", code: "PL" },
  homeTeam: { name: "Arsenal FC" },
  awayTeam: { name: "Chelsea FC" },
  score: { fullTime: { home: 2, away: 1 }, halfTime: { home: 1, away: 0 } },
  venue: "Emirates Stadium",
};

describe("football-data fixture normalization", () => {
  it("maps a finished match onto a fixture record", () => {
    const record = toFixtureRecord(MATCH);

    expect(record).not.toBeNull();
    expect(record?.externalId).toBe("497921");
    expect(record?.competition).toBe("Premier League");
    expect(record?.competitionCode).toBe("PL");
    expect(record?.season).toBe("2026");
    expect(record?.matchday).toBe(19);
    expect(record?.kickoffAt.toISOString()).toBe("2026-12-26T15:00:00.000Z");
    expect(record?.homeScore).toBe(2);
    expect(record?.awayScore).toBe(1);
    expect(record?.venue).toBe("Emirates Stadium");
  });

  it("leaves scores null on a match that has not been played", () => {
    const record = toFixtureRecord({
      ...MATCH,
      status: "TIMED",
      score: { fullTime: { home: null, away: null } },
    });

    expect(record?.status).toBe("TIMED");
    // Null, never 0: a 0 here would render as a goalless draw before kickoff.
    expect(record?.homeScore).toBeNull();
    expect(record?.awayScore).toBeNull();
  });

  it("drops a match with no kickoff time", () => {
    expect(toFixtureRecord({ ...MATCH, utcDate: "not a date" })).toBeNull();
  });

  it("drops a match missing a side", () => {
    expect(toFixtureRecord({ ...MATCH, awayTeam: { name: null } })).toBeNull();
    expect(toFixtureRecord({ ...MATCH, homeTeam: { name: "   " } })).toBeNull();
  });

  it("drops a payload that is not a match at all", () => {
    expect(toFixtureRecord({ unexpected: true })).toBeNull();
    expect(toFixtureRecord(null)).toBeNull();
  });

  it("survives a match with no competition, season or venue", () => {
    const record = toFixtureRecord({
      id: "abc",
      utcDate: "2026-12-26T15:00:00Z",
      status: "scheduled",
      homeTeam: { name: "Luton Town" },
      awayTeam: { name: "Burnley" },
    });

    expect(record?.competition).toBe("Unknown competition");
    expect(record?.competitionCode).toBeNull();
    expect(record?.season).toBeNull();
    expect(record?.venue).toBeNull();
    // Status is upper-cased so downstream comparisons do not have to care.
    expect(record?.status).toBe("SCHEDULED");
  });

  it("knows which statuses mean a result exists", () => {
    expect(isFinished("FINISHED")).toBe(true);
    expect(isFinished("awarded")).toBe(true);
    expect(isFinished("IN_PLAY")).toBe(false);
    expect(isFinished("POSTPONED")).toBe(false);
  });
});

describe("football-data provider configuration", () => {
  it("treats a blank key as unset, so the feature stays off", () => {
    expect(readFootballDataApiKey({ FOOTBALL_DATA_API_KEY: "   " })).toBeUndefined();
    expect(readFootballDataApiKey({})).toBeUndefined();
    expect(readFootballDataApiKey({ FOOTBALL_DATA_API_KEY: " abc " })).toBe("abc");
  });

  it("sends the key as a header and the window as query parameters", async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];

    const provider = new FootballDataProvider({
      apiKey: "test-key",
      competitions: ["PL"],
      fetchFn: (async (url: string, init: RequestInit) => {
        calls.push({ url, headers: init.headers as Record<string, string> });
        return new Response(JSON.stringify({ matches: [MATCH] }), { status: 200 });
      }) as unknown as typeof fetch,
    });

    const records = await provider.fetchFixtures({
      from: new Date("2026-12-20T00:00:00Z"),
      to: new Date("2027-01-20T00:00:00Z"),
    });

    expect(records).toHaveLength(1);
    expect(calls[0]?.headers["X-Auth-Token"]).toBe("test-key");
    // The key must never appear in the URL, which ends up in access logs.
    expect(calls[0]?.url).not.toContain("test-key");
    expect(calls[0]?.url).toContain("dateFrom=2026-12-20");
    expect(calls[0]?.url).toContain("dateTo=2027-01-20");
  });

  it("reports itself unconfigured without a key", () => {
    expect(new FootballDataProvider({ apiKey: undefined }).isConfigured()).toBe(
      Boolean(process.env.FOOTBALL_DATA_API_KEY),
    );
    expect(new FootballDataProvider({ apiKey: "set" }).isConfigured()).toBe(true);
  });

  it("raises on a provider error rather than silently storing nothing", async () => {
    const provider = new FootballDataProvider({
      apiKey: "test-key",
      fetchFn: (async () =>
        new Response("rate limited", { status: 429 })) as unknown as typeof fetch,
    });

    await expect(provider.fetchFixtures({ from: new Date(), to: new Date() })).rejects.toThrow(
      /HTTP 429/,
    );
  });
});
