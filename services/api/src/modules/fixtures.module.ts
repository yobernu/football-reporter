import {
  and,
  asc,
  desc,
  eq,
  fixtures,
  gte,
  inArray,
  lt,
  or,
  teams,
  type Database,
} from "@football-reporter/database";

/**
 * Public fixture reads.
 *
 * A fixture carries no editorial state, so there is no draft/published distinction to enforce
 * here — but the columns are still listed explicitly rather than selected with `*`, so a column
 * added later is a deliberate decision to expose it.
 */

/** Statuses that mean the match has been played to a result. */
const FINISHED_STATUSES = ["FINISHED", "AWARDED"] as const;

export interface PublicFixture {
  id: string;
  competition: string;
  competitionCode: string | null;
  matchday: number | null;
  kickoffAt: string;
  status: string;
  homeTeamName: string;
  awayTeamName: string;
  homeTeamSlug: string | null;
  awayTeamSlug: string | null;
  homeScore: number | null;
  awayScore: number | null;
  venue: string | null;
}

type FixtureRow = {
  id: string;
  competition: string;
  competitionCode: string | null;
  matchday: number | null;
  kickoffAt: Date;
  status: string;
  homeTeamName: string;
  awayTeamName: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number | null;
  awayScore: number | null;
  venue: string | null;
};

/** Turns team ids into slugs in one extra query, so the list endpoints stay a single join-free read. */
async function withTeamSlugs(db: Database, rows: FixtureRow[]): Promise<PublicFixture[]> {
  const ids = [
    ...new Set(
      rows.flatMap((row) => [row.homeTeamId, row.awayTeamId]).filter((id): id is string => !!id),
    ),
  ];

  const slugById = new Map<string, string>();
  if (ids.length > 0) {
    const teamRows = await db
      .select({ id: teams.id, slug: teams.slug })
      .from(teams)
      .where(inArray(teams.id, ids));
    for (const team of teamRows) {
      slugById.set(team.id, team.slug);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    competition: row.competition,
    competitionCode: row.competitionCode,
    matchday: row.matchday,
    kickoffAt: row.kickoffAt.toISOString(),
    status: row.status,
    homeTeamName: row.homeTeamName,
    awayTeamName: row.awayTeamName,
    homeTeamSlug: row.homeTeamId ? (slugById.get(row.homeTeamId) ?? null) : null,
    awayTeamSlug: row.awayTeamId ? (slugById.get(row.awayTeamId) ?? null) : null,
    homeScore: row.homeScore,
    awayScore: row.awayScore,
    venue: row.venue,
  }));
}

const SELECTION = {
  id: fixtures.id,
  competition: fixtures.competition,
  competitionCode: fixtures.competitionCode,
  matchday: fixtures.matchday,
  kickoffAt: fixtures.kickoffAt,
  status: fixtures.status,
  homeTeamName: fixtures.homeTeamName,
  awayTeamName: fixtures.awayTeamName,
  homeTeamId: fixtures.homeTeamId,
  awayTeamId: fixtures.awayTeamId,
  homeScore: fixtures.homeScore,
  awayScore: fixtures.awayScore,
  venue: fixtures.venue,
} as const;

/** Upcoming matches, soonest first. */
export async function listUpcomingFixtures(
  db: Database,
  options: { from?: Date; limit?: number } = {},
): Promise<PublicFixture[]> {
  const from = options.from ?? new Date();
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));

  const rows = await db
    .select(SELECTION)
    .from(fixtures)
    .where(gte(fixtures.kickoffAt, from))
    .orderBy(asc(fixtures.kickoffAt))
    .limit(limit);

  return withTeamSlugs(db, rows);
}

/** Recently finished matches, newest first. */
export async function listRecentResults(
  db: Database,
  options: { before?: Date; limit?: number } = {},
): Promise<PublicFixture[]> {
  const before = options.before ?? new Date();
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));

  const rows = await db
    .select(SELECTION)
    .from(fixtures)
    .where(and(inArray(fixtures.status, [...FINISHED_STATUSES]), lt(fixtures.kickoffAt, before)))
    .orderBy(desc(fixtures.kickoffAt))
    .limit(limit);

  return withTeamSlugs(db, rows);
}

/** One club's next fixture and last result, for the club hub page. */
export async function getTeamFixtureSummary(
  db: Database,
  teamSlug: string,
  options: { now?: Date } = {},
): Promise<{ next: PublicFixture | null; last: PublicFixture | null }> {
  const now = options.now ?? new Date();

  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(eq(teams.slug, teamSlug))
    .limit(1);

  if (!team) {
    return { next: null, last: null };
  }

  const involvesTeam = or(eq(fixtures.homeTeamId, team.id), eq(fixtures.awayTeamId, team.id));

  const [nextRows, lastRows] = await Promise.all([
    db
      .select(SELECTION)
      .from(fixtures)
      .where(and(involvesTeam, gte(fixtures.kickoffAt, now)))
      .orderBy(asc(fixtures.kickoffAt))
      .limit(1),
    db
      .select(SELECTION)
      .from(fixtures)
      .where(and(involvesTeam, inArray(fixtures.status, [...FINISHED_STATUSES])))
      .orderBy(desc(fixtures.kickoffAt))
      .limit(1),
  ]);

  const [next, last] = await Promise.all([
    withTeamSlugs(db, nextRows),
    withTeamSlugs(db, lastRows),
  ]);

  return { next: next[0] ?? null, last: last[0] ?? null };
}
