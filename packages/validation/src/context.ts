import { NotFoundError, type EvidenceLevel, type TransferStage } from "@football-reporter/core";
import {
  and,
  eq,
  editorialPolicies,
  evidence,
  gte,
  newsItems,
  or,
  publications,
  reports,
  sources,
  stories,
  type Database,
} from "@football-reporter/database";
import type { ReportValidationContext } from "./types";

/**
 * How far back to look for an already-published article that a new draft would duplicate.
 * Matches the story-matching window: beyond it, a similar headline is a genuinely new story
 * (the same fixture a season later, a transfer saga reopening) rather than a duplicate.
 */
export const DUPLICATE_LOOKBACK_HOURS = 72;

/**
 * Loads every piece of database state the rule engine needs for one story.
 * Keeping this separate keeps `runReportValidationRules` pure and unit-testable.
 */
export async function loadReportValidationContext(
  db: Database,
  storyId: string,
  options: { excludeReportId?: string; now?: Date } = {},
): Promise<ReportValidationContext> {
  const [story] = await db.select().from(stories).where(eq(stories.id, storyId)).limit(1);
  if (!story) {
    throw new NotFoundError("Story", storyId);
  }

  const evidenceRows = await db
    .select({
      evidenceId: evidence.id,
      newsItemId: evidence.newsItemId,
      evidenceLevel: evidence.evidenceLevel,
      sourceIndependenceGroup: evidence.sourceIndependenceGroup,
      claimText: evidence.claimText,
      permittedExcerpt: newsItems.permittedExcerpt,
      sourceId: sources.id,
      sourceName: sources.name,
    })
    .from(evidence)
    .innerJoin(newsItems, eq(evidence.newsItemId, newsItems.id))
    .innerJoin(sources, eq(newsItems.sourceId, sources.id))
    .where(eq(evidence.storyId, storyId));

  const [policy] = await db
    .select()
    .from(editorialPolicies)
    .where(eq(editorialPolicies.category, story.primaryCategory))
    .limit(1);

  // Reports for this story, plus recently published reports for *other* stories.
  //
  // Checking only within the story caught a story that generated twice, but not the case that
  // actually reaches readers: late coverage opens a parallel story, that story writes its own
  // article, and the site carries two near-identical pieces about one event. Comparing against
  // what has recently gone live closes that, and the window keeps the comparison set small.
  const duplicateWindowStart = new Date(
    (options.now ?? new Date()).getTime() - DUPLICATE_LOOKBACK_HOURS * 3_600_000,
  );

  const existingReportRows = await db
    .select({
      id: reports.id,
      title: reports.title,
      slug: reports.slug,
      status: reports.editorialStatus,
    })
    .from(reports)
    .leftJoin(publications, eq(publications.reportId, reports.id))
    .where(
      or(
        eq(reports.storyId, storyId),
        and(
          eq(publications.status, "PUBLISHED"),
          gte(publications.publishedAt, duplicateWindowStart),
        ),
      ),
    );

  const independentGroups = new Set(evidenceRows.map((row) => row.sourceIndependenceGroup));

  // Trailing-hour publication count for this category, backing the rate ceiling. Counted in the
  // database rather than in process memory so it survives a restart and holds across replicas.
  const since = new Date((options.now ?? new Date()).getTime() - 3_600_000);
  const recentRows = await db
    .select({ id: publications.id })
    .from(publications)
    .innerJoin(reports, eq(publications.reportId, reports.id))
    .where(
      and(
        eq(reports.primaryCategory, story.primaryCategory),
        eq(publications.status, "PUBLISHED"),
        // Only automation counts against the automation ceiling.
        eq(publications.trigger, "automatic"),
        gte(publications.publishedAt, since),
      ),
    );

  return {
    storyId,
    storyStatus: story.processingStatus,
    storyCategory: story.primaryCategory,
    storyImportanceScore: Number(story.importanceScore),
    transferStage: story.transferStage as TransferStage | null,
    verificationLevel: story.verificationStatus as EvidenceLevel,
    independentSourceCount: independentGroups.size,
    evidence: evidenceRows.map((row) => ({
      evidenceId: row.evidenceId,
      newsItemId: row.newsItemId,
      sourceId: row.sourceId,
      sourceName: row.sourceName,
      evidenceLevel: row.evidenceLevel as EvidenceLevel,
      sourceIndependenceGroup: row.sourceIndependenceGroup,
      claimText: row.claimText,
      permittedExcerpt: row.permittedExcerpt,
    })),
    recentAutoPublishCount: recentRows.length,
    policy: policy
      ? {
          category: policy.category,
          minimumEvidenceLevel: policy.minimumEvidenceLevel as EvidenceLevel,
          minimumImportanceScore: Number(policy.minimumImportanceScore),
          maxPublishesPerHour: policy.maxPublishesPerHour,
          automaticPublishEnabled: policy.automaticPublishEnabled,
          requiresManualReview: policy.requiresManualReview,
          globalKillSwitch: policy.globalKillSwitch,
          isActive: policy.isActive,
        }
      : null,
    existingReports: existingReportRows.filter((row) => row.id !== options.excludeReportId),
  };
}

/** Returns true when any editorial policy has the global kill switch engaged (BR-001). */
export async function isGlobalKillSwitchEngaged(db: Database): Promise<boolean> {
  const [row] = await db
    .select({ id: editorialPolicies.id })
    .from(editorialPolicies)
    .where(and(eq(editorialPolicies.globalKillSwitch, true), eq(editorialPolicies.isActive, true)))
    .limit(1);
  return Boolean(row);
}
