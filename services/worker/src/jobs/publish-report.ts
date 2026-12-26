import {
  ConflictError,
  NotFoundError,
  WEBSITE_PLATFORM,
  assertReportTransition,
  utcNow,
  type ReportStatus,
} from "@football-reporter/core";
import {
  and,
  eq,
  evidence,
  publications,
  reportSources,
  reports,
  type Database,
} from "@football-reporter/database";
import {
  evaluatePublicationEligibility,
  loadReportValidationContext,
  reconcilePublicationState,
  runReportValidationRules,
  type PublicationTrigger,
  type ReportValidationResult,
} from "@football-reporter/validation";
import { revalidateReport, type RevalidateDeps } from "./revalidate-site";

export interface PublishReportDeps {
  trigger?: PublicationTrigger;
  /** Base URL of the public site, used to build the canonical article URL. */
  siteUrl?: string;
  now?: Date;
  /** Overrides for the reader-cache purge; tests inject a fetch here. */
  revalidate?: RevalidateDeps;
}

export interface PublishReportResult {
  reportId: string;
  published: boolean;
  alreadyPublished: boolean;
  publicationId: string | null;
  publicUrl: string | null;
  reason: string;
  validation: ReportValidationResult | null;
}

function resolveSiteUrl(explicit?: string): string {
  return (explicit ?? process.env.WEB_URL ?? "http://localhost:31302").replace(/\/+$/, "");
}

/**
 * Publishes an approved report to the public website.
 *
 * Enforces BR-001 (eligibility is re-checked at publish time, not trusted from approval) and
 * BR-008 (an existing publication is reconciled rather than duplicated). The
 * `UNIQUE(report_id, platform)` constraint is the final guarantee against a double article.
 */
export async function publishReportById(
  db: Database,
  reportId: string,
  deps: PublishReportDeps = {},
): Promise<PublishReportResult> {
  const now = deps.now ?? utcNow();
  const trigger = deps.trigger ?? "automatic";
  const siteUrl = resolveSiteUrl(deps.siteUrl);

  const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
  if (!report) {
    throw new NotFoundError("Report", reportId);
  }

  const [existing] = await db
    .select()
    .from(publications)
    .where(and(eq(publications.reportId, reportId), eq(publications.platform, WEBSITE_PLATFORM)))
    .limit(1);

  // BR-008: reconcile before doing anything, so a retry never creates a second article.
  const reconciliation = reconcilePublicationState(
    existing
      ? {
          status: existing.status,
          publishedAt: existing.publishedAt,
          unpublishedAt: existing.unpublishedAt,
        }
      : null,
  );

  if (reconciliation.action === "REUSE") {
    return {
      reportId,
      published: false,
      alreadyPublished: true,
      publicationId: existing?.id ?? null,
      publicUrl: existing?.publicUrl ?? null,
      reason: reconciliation.reason,
      validation: null,
    };
  }

  // BR-001: eligibility is recomputed now; approval may have gone stale.
  const context = await loadReportValidationContext(db, report.storyId, {
    excludeReportId: reportId,
  });
  const citedRows = await db
    .select({ evidenceId: reportSources.evidenceId, claimText: evidence.claimText })
    .from(reportSources)
    .innerJoin(evidence, eq(reportSources.evidenceId, evidence.id))
    .where(eq(reportSources.reportId, reportId));

  const validation = runReportValidationRules(context, {
    title: report.title,
    slug: report.slug,
    summary: report.summary,
    body: report.body,
    category: report.primaryCategory,
    reportType: report.reportType,
    confirmationStatus: report.confirmationStatus as never,
    claims: citedRows.map((row) => ({ text: row.claimText, evidenceIds: [row.evidenceId] })),
  });

  const decision = evaluatePublicationEligibility(validation, {
    trigger,
    reportStatus: report.editorialStatus,
  });

  if (!decision.allowed) {
    // A blocked attempt is recorded so operators can see why (FR-OPS-004).
    if (existing) {
      await db
        .update(publications)
        .set({ status: "FAILED", errorMessage: decision.reason, updatedAt: now })
        .where(eq(publications.id, existing.id));
    }
    return {
      reportId,
      published: false,
      alreadyPublished: false,
      publicationId: existing?.id ?? null,
      publicUrl: null,
      reason: decision.reason,
      validation,
    };
  }

  const publicUrl = `${siteUrl}/articles/${report.slug}`;
  const currentStatus = report.editorialStatus as ReportStatus;
  const publishingStatus =
    currentStatus === "PUBLISHING"
      ? "PUBLISHING"
      : assertReportTransition(currentStatus, "PUBLISHING");

  try {
    const publicationId = await db.transaction(async (tx) => {
      await tx
        .update(reports)
        .set({ editorialStatus: publishingStatus, updatedAt: now })
        .where(eq(reports.id, reportId));

      // The unique index on (report_id, platform) makes this upsert the single source of truth.
      const [row] = await tx
        .insert(publications)
        .values({
          reportId,
          platform: WEBSITE_PLATFORM,
          status: "PUBLISHED",
          trigger,
          publishedAt: now,
          unpublishedAt: null,
          publicUrl,
          errorMessage: null,
        })
        .onConflictDoUpdate({
          target: [publications.reportId, publications.platform],
          set: {
            status: "PUBLISHED",
            trigger,
            publishedAt: now,
            unpublishedAt: null,
            publicUrl,
            errorMessage: null,
            updatedAt: now,
          },
        })
        .returning({ id: publications.id });

      if (!row) {
        throw new ConflictError("Failed to record publication");
      }

      await tx
        .update(reports)
        .set({
          editorialStatus: assertReportTransition(publishingStatus, "PUBLISHED"),
          publicationStatus: "PUBLISHED",
          updatedAt: now,
        })
        .where(eq(reports.id, reportId));

      return row.id;
    });

    // The transaction has committed, so the article is live; purging the reader cache is a
    // best-effort follow-up that never fails the publish.
    await revalidateReport(db, reportId, deps.revalidate);

    return {
      reportId,
      published: true,
      alreadyPublished: false,
      publicationId,
      publicUrl,
      reason: decision.reason,
      validation,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    // Leave a durable trace and put the report back in a retryable state.
    await db
      .update(publications)
      .set({ status: "FAILED", errorMessage: message, updatedAt: utcNow() })
      .where(and(eq(publications.reportId, reportId), eq(publications.platform, WEBSITE_PLATFORM)));

    await db
      .update(reports)
      .set({ editorialStatus: "FAILED", publicationStatus: "UNPUBLISHED", updatedAt: utcNow() })
      .where(eq(reports.id, reportId));

    throw error;
  }
}
