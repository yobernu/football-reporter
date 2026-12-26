import { toUtcDate } from "@football-reporter/core";
import { z } from "zod";
import { assertSafeSourceUrl } from "./normalize";
import { collectorUserAgent } from "./types";

/**
 * Football-Data.org's free tier, which covers the Premier League.
 *
 * Separate from `rest-provider.ts` on purpose: that adapter normalizes *news items*, and a
 * fixture is not one. Forcing a match into a headline-and-excerpt shape would lose the scores
 * and the kickoff time, which are the whole point.
 *
 * The whole feature is optional. Without `FOOTBALL_DATA_API_KEY` the provider reports itself
 * unconfigured and the fixtures surfaces stay hidden, so a deployment never fails over it.
 */

export const FOOTBALL_DATA_BASE_URL = "https://api.football-data.org/v4";

/** Free-tier competition codes. Premier League only in V1. */
export const DEFAULT_COMPETITIONS = ["PL"] as const;

const scoreSchema = z
  .object({
    home: z.number().int().nullable().optional(),
    away: z.number().int().nullable().optional(),
  })
  .optional();

const matchSchema = z.object({
  id: z.union([z.number(), z.string()]),
  utcDate: z.string(),
  status: z.string(),
  matchday: z.number().int().nullable().optional(),
  season: z
    .object({ startDate: z.string().optional(), endDate: z.string().optional() })
    .nullable()
    .optional(),
  competition: z
    .object({ name: z.string().optional(), code: z.string().optional() })
    .nullable()
    .optional(),
  homeTeam: z.object({ name: z.string().nullable().optional() }),
  awayTeam: z.object({ name: z.string().nullable().optional() }),
  score: z.object({ fullTime: scoreSchema, halfTime: scoreSchema }).nullable().optional(),
  venue: z.string().nullable().optional(),
});

const matchesResponseSchema = z.object({ matches: z.array(matchSchema).default([]) });

export interface FixtureRecord {
  externalId: string;
  competition: string;
  competitionCode: string | null;
  season: string | null;
  matchday: number | null;
  kickoffAt: Date;
  status: string;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number | null;
  awayScore: number | null;
  venue: string | null;
}

/** Statuses the provider uses for a match that has been played to a result. */
export const FINISHED_STATUSES = new Set(["FINISHED", "AWARDED"]);

export function isFinished(status: string): boolean {
  return FINISHED_STATUSES.has(status.toUpperCase());
}

export function readFootballDataApiKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const key = env.FOOTBALL_DATA_API_KEY?.trim();
  return key ? key : undefined;
}

/** Maps one provider match onto our row shape, or null when it is unusable. */
export function toFixtureRecord(raw: unknown): FixtureRecord | null {
  const parsed = matchSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }

  const match = parsed.data;
  const kickoffAt = toUtcDate(match.utcDate);
  const homeTeamName = match.homeTeam.name?.trim();
  const awayTeamName = match.awayTeam.name?.trim();

  // A match with no kickoff time or no named sides cannot be shown or ordered, so it is
  // dropped rather than stored half-formed.
  if (!kickoffAt || !homeTeamName || !awayTeamName) {
    return null;
  }

  const fullTime = match.score?.fullTime;

  return {
    externalId: String(match.id),
    competition: match.competition?.name?.trim() || "Unknown competition",
    competitionCode: match.competition?.code?.trim() || null,
    season: match.season?.startDate?.slice(0, 4) ?? null,
    matchday: match.matchday ?? null,
    kickoffAt,
    status: match.status.toUpperCase(),
    homeTeamName,
    awayTeamName,
    homeScore: fullTime?.home ?? null,
    awayScore: fullTime?.away ?? null,
    venue: match.venue?.trim() || null,
  };
}

export interface FixtureFetchOptions {
  competitions?: readonly string[];
  dateFrom?: Date;
  dateTo?: Date;
  apiKey?: string | undefined;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  baseUrl?: string;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export class FootballDataProvider {
  constructor(private readonly options: FixtureFetchOptions = {}) {}

  isConfigured(): boolean {
    return Boolean(this.options.apiKey ?? readFootballDataApiKey());
  }

  /** Fetches matches for each competition in the window; a failing competition is skipped. */
  async fetchFixtures(window: { from: Date; to: Date }): Promise<FixtureRecord[]> {
    const apiKey = this.options.apiKey ?? readFootballDataApiKey();
    if (!apiKey) {
      throw new Error("FOOTBALL_DATA_API_KEY is not set");
    }

    const fetchFn = this.options.fetchFn ?? fetch;
    const baseUrl = this.options.baseUrl ?? FOOTBALL_DATA_BASE_URL;
    const competitions = this.options.competitions ?? DEFAULT_COMPETITIONS;
    const records: FixtureRecord[] = [];

    for (const code of competitions) {
      const url = new URL(`${baseUrl}/competitions/${encodeURIComponent(code)}/matches`);
      url.searchParams.set("dateFrom", isoDay(window.from));
      url.searchParams.set("dateTo", isoDay(window.to));
      assertSafeSourceUrl(url.toString());

      const response = await fetchFn(url.toString(), {
        method: "GET",
        headers: {
          // The key is a header, never a query parameter: query strings end up in access logs.
          "X-Auth-Token": apiKey,
          Accept: "application/json",
          "User-Agent": collectorUserAgent(),
        },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
      });

      if (!response.ok) {
        throw new Error(`Fixture fetch failed with HTTP ${response.status} for ${code}`);
      }

      const payload = matchesResponseSchema.parse(await response.json());
      for (const match of payload.matches) {
        const record = toFixtureRecord(match);
        if (record) {
          records.push(record);
        }
      }
    }

    return records;
  }
}
