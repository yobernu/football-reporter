import { aiRuns, and, gte, sql, type Database } from "@football-reporter/database";

/**
 * How much the newsroom has spent on AI today, and whether it may spend more.
 *
 * The cap exists because report generation is the one unbounded paid call in the pipeline:
 * classification and evidence scoring both fall back to deterministic rules when the provider is
 * unavailable, but generation has no fallback, and a story-grouping bug that splits one event
 * into fifty stories would otherwise bill fifty generations before anyone noticed.
 */

/** Start of the current UTC day. Spend is counted per UTC day so it matches `timestamptz` rows. */
export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export interface DailySpend {
  /** USD spent on priced calls since the start of the UTC day. */
  totalUsd: number;
  /** Calls whose model had no known price; their cost is not in `totalUsd`. */
  unpricedRuns: number;
  totalRuns: number;
}

export async function getDailyAiSpend(db: Database, now = new Date()): Promise<DailySpend> {
  const [row] = await db
    .select({
      totalUsd: sql<string>`coalesce(sum(${aiRuns.estimatedCostUsd}), 0)`,
      unpricedRuns: sql<string>`count(*) filter (where ${aiRuns.estimatedCostUsd} is null)`,
      totalRuns: sql<string>`count(*)`,
    })
    .from(aiRuns)
    .where(and(gte(aiRuns.startedAt, startOfUtcDay(now))));

  return {
    totalUsd: Number(row?.totalUsd ?? 0),
    unpricedRuns: Number(row?.unpricedRuns ?? 0),
    totalRuns: Number(row?.totalRuns ?? 0),
  };
}

/** Reads the configured daily ceiling, or null when none is set. */
export function readDailyCostLimit(raw = process.env.AI_DAILY_COST_LIMIT_USD): number | null {
  const limit = Number(raw);
  return Number.isFinite(limit) && limit > 0 ? limit : null;
}

export interface SpendCheck {
  withinBudget: boolean;
  limitUsd: number | null;
  spentUsd: number;
}

/**
 * Checked before a generation call, never after: the point is to decline the spend, not to
 * discover it. With no limit configured, spending is unrestricted and this always allows.
 */
export async function checkDailyBudget(
  db: Database,
  options: { now?: Date; limitUsd?: number | null } = {},
): Promise<SpendCheck> {
  const limitUsd = options.limitUsd === undefined ? readDailyCostLimit() : options.limitUsd;
  if (limitUsd === null) {
    return { withinBudget: true, limitUsd: null, spentUsd: 0 };
  }

  const { totalUsd } = await getDailyAiSpend(db, options.now ?? new Date());
  return { withinBudget: totalUsd < limitUsd, limitUsd, spentUsd: totalUsd };
}
