import {
  ConflictError,
  NotFoundError,
  ValidationError,
  assertReportTransition,
  clampExcerpt,
  utcNow,
  type ReportStatus,
} from "@football-reporter/core";
import {
  and,
  desc,
  eq,
  evidence,
  newsItems,
  reportRevisions,
  reportSources,
  reports,
  sources,
  sql,
  stories,
  type Database,
} from "@football-reporter/database";
import {
  loadReportValidationContext,
  runReportValidationRules,
  type ReportValidationResult,
} from "@football-reporter/validation";
import { recordAdminAction } from "./audit.module";

export interface ReportListFilter {
  editorialStatus?: string;
  publicationStatus?: string;
  primaryCategory?: string;
  page?: number;
  pageSize?: number;
}

export async function listReports(db: Database, filter: ReportListFilter) {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [];
  if (filter.editorialStatus) {
    conditions.push(eq(reports.editorialStatus, filter.editorialStatus));
  }
  if (filter.publicationStatus) {
    conditions.push(eq(reports.publicationStatus, filter.publicationStatus));
  }
  if (filter.primaryCategory) {
    conditions.push(eq(reports.primaryCategory, filter.primaryCategory));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(reports)
    .where(whereClause);

  const rows = await db
    .select({
      id: reports.id,
      storyId: reports.storyId,
      title: reports.title,
      slug: reports.slug,
      summary: reports.summary,
      primaryCategory: reports.primaryCategory,
      reportType: reports.reportType,
      confirmationStatus: reports.confirmationStatus,
      editorialStatus: reports.editorialStatus,
      publicationStatus: reports.publicationStatus,
      generatedBy: reports.generatedBy,
      modelName: reports.modelName,
      promptVersion: reports.promptVersion,
      createdAt: reports.createdAt,
      updatedAt: reports.updatedAt,
      storyVerificationStatus: stories.verificationStatus,
      storyImportanceScore: stories.importanceScore,
      storyTransferStage: stories.transferStage,
      // Columns are spelled out: a drizzle `${table.column}` inside a raw subquery renders
      // unqualified and would silently bind to the subquery's own table.
      sourceCount: sql<number>`(
        SELECT count(*)::int FROM report_sources WHERE report_sources.report_id = reports.id
      )`,
    })
    .from(reports)
    .innerJoin(stories, eq(reports.storyId, stories.id))
    .where(whereClause)
    .orderBy(desc(reports.updatedAt))
    .limit(pageSize)
    .offset(offset);

  return { reports: rows, pagination: { page, pageSize, total: countRow?.total ?? 0 } };
}

/** Report plus the evidence it cites, for side-by-side editorial review (FR-EVIDENCE-010). */
export async function getReportDetail(db: Database, reportId: string) {
  const [row] = await db
    .select({ report: reports, story: stories })
    .from(reports)
    .innerJoin(stories, eq(reports.storyId, stories.id))
    .where(eq(reports.id, reportId))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Report", reportId);
  }

  const citedSources = await db
    .select({
      id: reportSources.id,
      evidenceId: reportSources.evidenceId,
      newsItemId: reportSources.newsItemId,
      attributionText: reportSources.attributionText,
      claimText: evidence.claimText,
      evidenceLevel: evidence.evidenceLevel,
      sourceIndependenceGroup: evidence.sourceIndependenceGroup,
      confidence: evidence.confidence,
      evaluationReason: evidence.evaluationReason,
      originalTitle: newsItems.originalTitle,
      originalUrl: newsItems.originalUrl,
      permittedExcerpt: newsItems.permittedExcerpt,
      publishedAt: newsItems.publishedAt,
      sourceName: sources.name,
      sourceReliability: sources.reliabilityLevel,
    })
    .from(reportSources)
    .innerJoin(evidence, eq(reportSources.evidenceId, evidence.id))
    .innerJoin(newsItems, eq(reportSources.newsItemId, newsItems.id))
    .innerJoin(sources, eq(newsItems.sourceId, sources.id))
    .where(eq(reportSources.reportId, reportId));

  const revisions = await db
    .select()
    .from(reportRevisions)
    .where(eq(reportRevisions.reportId, reportId))
    .orderBy(desc(reportRevisions.createdAt));

  const validation = await validateReportForReview(db, reportId);

  return { report: row.report, story: row.story, sources: citedSources, revisions, validation };
}

/** Runs the editorial rule engine against a stored report without changing its state. */
export async function validateReportForReview(
  db: Database,
  reportId: string,
): Promise<ReportValidationResult> {
  const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
  if (!report) {
    throw new NotFoundError("Report", reportId);
  }

  const context = await loadReportValidationContext(db, report.storyId, {
    excludeReportId: reportId,
  });

  const citedRows = await db
    .select({ evidenceId: reportSources.evidenceId, claimText: evidence.claimText })
    .from(reportSources)
    .innerJoin(evidence, eq(reportSources.evidenceId, evidence.id))
    .where(eq(reportSources.reportId, reportId));

  return runReportValidationRules(context, {
    title: report.title,
    slug: report.slug,
    summary: report.summary,
    body: report.body,
    category: report.primaryCategory,
    reportType: report.reportType,
    confirmationStatus: report.confirmationStatus as never,
    claims: citedRows.map((item) => ({
      text: item.claimText,
      evidenceIds: [item.evidenceId],
    })),
  });
}

/** Records a revision before applying an administrator's edit (FR-EDITORIAL-004). */
export async function updateReportContent(
  db: Database,
  adminUserId: string,
  reportId: string,
  patch: { title?: string; summary?: string; body?: string; revisionReason: string },
) {
  const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
  if (!report) {
    throw new NotFoundError("Report", reportId);
  }
  if (report.editorialStatus === "REJECTED" || report.editorialStatus === "RETRACTED") {
    throw new ConflictError(`A ${report.editorialStatus} report cannot be edited`);
  }

  const now = utcNow();

  await db.transaction(async (tx) => {
    // The revision stores the text as it was before this edit.
    await tx.insert(reportRevisions).values({
      reportId,
      title: report.title,
      summary: report.summary,
      body: report.body,
      revisionReason: patch.revisionReason.trim(),
      editedBy: adminUserId,
    });

    await tx
      .update(reports)
      .set({
        ...(patch.title !== undefined ? { title: clampExcerpt(patch.title, 200) } : {}),
        ...(patch.summary !== undefined ? { summary: clampExcerpt(patch.summary, 500) } : {}),
        ...(patch.body !== undefined ? { body: patch.body.trim() } : {}),
        generatedBy: "ai+human",
        updatedAt: now,
      })
      .where(eq(reports.id, reportId));
  });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "report.edit",
    resourceType: "report",
    resourceId: reportId,
    metadata: { revisionReason: patch.revisionReason, fields: Object.keys(patch) },
  });

  return getReportDetail(db, reportId);
}

/**
 * Approves a report and queues it for publishing.
 * Validation is re-run first: an editor may override policy warnings, but never an editorial
 * integrity failure such as a fabricated evidence reference or rumour worded as confirmed.
 */
export async function approveReport(db: Database, adminUserId: string, reportId: string) {
  const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
  if (!report) {
    throw new NotFoundError("Report", reportId);
  }

  const validation = await validateReportForReview(db, reportId);
  if (!validation.approvable) {
    const blocking = validation.findings
      .filter((item) => item.severity === "error")
      .map((item) => `${item.code}: ${item.message}`)
      .join(" | ");
    throw new ValidationError(`Report cannot be approved until these are fixed — ${blocking}`);
  }

  const now = utcNow();
  const approved = assertReportTransition(report.editorialStatus as ReportStatus, "APPROVED");
  const readyToPublish = assertReportTransition(approved, "READY_TO_PUBLISH");

  const [updated] = await db
    .update(reports)
    .set({ editorialStatus: readyToPublish, rejectionReason: null, updatedAt: now })
    .where(eq(reports.id, reportId))
    .returning();

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "report.approve",
    resourceType: "report",
    resourceId: reportId,
    metadata: { warnings: validation.findings.map((item) => item.code) },
  });

  return { report: updated, validation };
}

/** Rejects a report. A reason is mandatory (FR-EDITORIAL-006). */
export async function rejectReport(
  db: Database,
  adminUserId: string,
  reportId: string,
  reason: string,
) {
  const trimmed = reason.trim();
  if (trimmed.length === 0) {
    throw new ValidationError("A rejection reason is required");
  }

  const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
  if (!report) {
    throw new NotFoundError("Report", reportId);
  }

  const nextStatus = assertReportTransition(report.editorialStatus as ReportStatus, "REJECTED");
  const now = utcNow();

  const [updated] = await db
    .update(reports)
    .set({ editorialStatus: nextStatus, rejectionReason: trimmed, updatedAt: now })
    .where(eq(reports.id, reportId))
    .returning();

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "report.reject",
    resourceType: "report",
    resourceId: reportId,
    metadata: { reason: trimmed },
  });

  return { report: updated };
}
