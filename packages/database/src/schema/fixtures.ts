import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { teams } from "./entities";

/**
 * Scheduled matches and their results.
 *
 * One table, not the "fixtures plus results" pair the plan sketched: a result is a fixture that
 * has finished, and splitting them would mean moving a row between tables on the whistle and
 * keeping two sources of truth for the same match. `status` and the nullable scores carry the
 * distinction instead.
 *
 * Team names arrive as the provider spells them and are kept verbatim; `homeTeamId` /
 * `awayTeamId` are filled in only when the name resolves to a club we monitor, so a Big Six
 * fixture against a club we do not track still stores correctly.
 */
export const fixtures = pgTable(
  "fixtures",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** The provider's match id. Unique, so a re-sync updates rather than duplicates. */
    externalId: text("external_id").notNull().unique(),
    provider: text("provider").notNull().default("football-data"),
    competition: text("competition").notNull(),
    competitionCode: text("competition_code"),
    season: text("season"),
    matchday: integer("matchday"),
    kickoffAt: timestamp("kickoff_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("SCHEDULED"),
    homeTeamId: uuid("home_team_id").references(() => teams.id, { onDelete: "set null" }),
    homeTeamName: text("home_team_name").notNull(),
    awayTeamId: uuid("away_team_id").references(() => teams.id, { onDelete: "set null" }),
    awayTeamName: text("away_team_name").notNull(),
    homeScore: integer("home_score"),
    awayScore: integer("away_score"),
    venue: text("venue"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("fixtures_kickoff_idx").on(table.kickoffAt),
    index("fixtures_status_idx").on(table.status, table.kickoffAt),
    index("fixtures_home_team_idx").on(table.homeTeamId, table.kickoffAt),
    index("fixtures_away_team_idx").on(table.awayTeamId, table.kickoffAt),
  ],
);
