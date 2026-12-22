import { NotFoundError, type EvidenceLevel, type TransferStage } from "@football-reporter/core";
import {
  and,
  eq,
  editorialPolicies,
  evidence,
  newsItems,
  reports,
  sources,
  stories,
  type Database,
} from "@football-reporter/database";
import type { ReportValidationContext } from "./types";

/**
 * Loads every piece of database state the rule engine needs for one story.
 * Keeping this separate keeps `runReportValidationRules` pure and unit-testable.
 */
export async function loadReportValidationContext(
  db: Database,
  storyId: string,
  options: { excludeReportId?: string } = {},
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

  const existingReportRows = await db
    .select({
      id: reports.id,
      title: reports.title,
      slug: reports.slug,
      status: reports.editorialStatus,
    })
    .from(reports)
    .where(eq(reports.storyId, storyId));

  const independentGroups = new Set(evidenceRows.map((row) => row.sourceIndependenceGroup));

  return {
    storyId,
    storyStatus: story.processingStatus,
    storyCategory: story.primaryCategory,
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
    policy: policy
      ? {
          category: policy.category,
          minimumEvidenceLevel: policy.minimumEvidenceLevel as EvidenceLevel,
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
