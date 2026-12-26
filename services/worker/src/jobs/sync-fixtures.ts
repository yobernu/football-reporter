import { normalizeAlias, utcNow } from "@football-reporter/core";
import { fixtures, teamAliases, teams, type Database } from "@football-reporter/database";
import {
  FootballDataProvider,
  readFootballDataApiKey,
  type FixtureRecord,
} from "@football-reporter/news-sources";

/**
 * Keeps the fixtures table in step with the provider.
 *
 * The window is deliberately asymmetric: a few days back so a finished match picks up its
 * score and any post-match status change, and several weeks forward so club pages can show a
 * next fixture. Re-syncing is an upsert on the provider's match id, so running it more often
 * than needed costs an API call and changes nothing else.
 */

export const FIXTURE_SYNC_PAST_DAYS = 4;
export const FIXTURE_SYNC_FUTURE_DAYS = 30;

export interface SyncFixturesDeps {
  provider?: Pick<FootballDataProvider, "fetchFixtures" | "isConfigured">;
  now?: Date;
  pastDays?: number;
  futureDays?: number;
}

export interface SyncFixturesResult {
  skipped: boolean;
  skipReason?: string;
  fetched: number;
  upserted: number;
  matchedTeams: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * Resolves provider team names onto our clubs via the alias table we already maintain, so
 * "Spurs", "Tottenham Hotspur FC" and "Tottenham" all land on the same row. A name we do not
 * recognise is left unlinked rather than guessed at — plenty of fixtures are against clubs
 * outside the Big Six, and a wrong link would put another club's match on a club page.
 */
async function buildTeamIndex(db: Database): Promise<Map<string, string>> {
  const index = new Map<string, string>();

  const teamRows = await db.select({ id: teams.id, name: teams.name }).from(teams);
  for (const row of teamRows) {
    index.set(normalizeAlias(row.name), row.id);
  }

  const aliasRows = await db
    .select({ teamId: teamAliases.teamId, normalizedAlias: teamAliases.normalizedAlias })
    .from(teamAliases);
  for (const row of aliasRows) {
    index.set(row.normalizedAlias, row.teamId);
  }

  return index;
}

/** Trims the suffixes providers add ("Arsenal FC") before looking a club up. */
export function teamLookupKeys(name: string): string[] {
  const normalized = normalizeAlias(name);
  const withoutSuffix = normalized.replace(/\s+(fc|afc|cf)$/u, "").trim();
  return withoutSuffix && withoutSuffix !== normalized ? [normalized, withoutSuffix] : [normalized];
}

function resolveTeamId(index: Map<string, string>, name: string): string | null {
  for (const key of teamLookupKeys(name)) {
    const id = index.get(key);
    if (id) {
      return id;
    }
  }
  return null;
}

export async function syncFixtures(
  db: Database,
  deps: SyncFixturesDeps = {},
): Promise<SyncFixturesResult> {
  const provider = deps.provider ?? new FootballDataProvider();

  // Not configured is a normal state, not a failure: the whole feature is optional.
  if (!provider.isConfigured() && !readFootballDataApiKey()) {
    return {
      skipped: true,
      skipReason: "FOOTBALL_DATA_API_KEY is not set; fixtures are disabled",
      fetched: 0,
      upserted: 0,
      matchedTeams: 0,
    };
  }

  const now = deps.now ?? utcNow();
  const records = await provider.fetchFixtures({
    from: new Date(now.getTime() - (deps.pastDays ?? FIXTURE_SYNC_PAST_DAYS) * DAY_MS),
    to: new Date(now.getTime() + (deps.futureDays ?? FIXTURE_SYNC_FUTURE_DAYS) * DAY_MS),
  });

  if (records.length === 0) {
    return { skipped: false, fetched: 0, upserted: 0, matchedTeams: 0 };
  }

  const index = await buildTeamIndex(db);
  let upserted = 0;
  let matchedTeams = 0;

  for (const record of records) {
    const homeTeamId = resolveTeamId(index, record.homeTeamName);
    const awayTeamId = resolveTeamId(index, record.awayTeamName);
    if (homeTeamId) {
      matchedTeams += 1;
    }
    if (awayTeamId) {
      matchedTeams += 1;
    }

    const row = toRow(record, homeTeamId, awayTeamId, now);

    await db
      .insert(fixtures)
      .values(row)
      .onConflictDoUpdate({
        target: fixtures.externalId,
        // Everything but the identity is refreshed: a postponement moves the kickoff, a
        // finished match gains its score, and a venue can change late.
        set: {
          competition: row.competition,
          competitionCode: row.competitionCode,
          season: row.season,
          matchday: row.matchday,
          kickoffAt: row.kickoffAt,
          status: row.status,
          homeTeamId: row.homeTeamId,
          homeTeamName: row.homeTeamName,
          awayTeamId: row.awayTeamId,
          awayTeamName: row.awayTeamName,
          homeScore: row.homeScore,
          awayScore: row.awayScore,
          venue: row.venue,
          lastSyncedAt: now,
          updatedAt: now,
        },
      });

    upserted += 1;
  }

  return { skipped: false, fetched: records.length, upserted, matchedTeams };
}

function toRow(
  record: FixtureRecord,
  homeTeamId: string | null,
  awayTeamId: string | null,
  now: Date,
) {
  return {
    externalId: record.externalId,
    provider: "football-data",
    competition: record.competition,
    competitionCode: record.competitionCode,
    season: record.season,
    matchday: record.matchday,
    kickoffAt: record.kickoffAt,
    status: record.status,
    homeTeamId,
    homeTeamName: record.homeTeamName,
    awayTeamId,
    awayTeamName: record.awayTeamName,
    homeScore: record.homeScore,
    awayScore: record.awayScore,
    venue: record.venue,
    lastSyncedAt: now,
    updatedAt: now,
  };
}
