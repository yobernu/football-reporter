import {
  NotFoundError,
  ValidationError,
  WEBSITE_PLATFORM,
  assertReportTransition,
  clampExcerpt,
  utcNow,
  type ReportStatus,
} from "@football-reporter/core";
import {
  and,
  desc,
  editorialPolicies,
  eq,
  evidence,
  publications,
  reportRevisions,
  reportSources,
  reports,
  type Database,
} from "@football-reporter/database";
import {
  evaluatePublicationEligibility,
  loadReportValidationContext,
  runReportValidationRules,
} from "@football-reporter/validation";
import type { ReportCorrectPayload, ReportPublishPayload } from "@football-reporter/queue";
import { recordAdminAction } from "./audit.module";

export interface ReportPublishEnqueuer {
  enqueuePublish(payload: ReportPublishPayload): Promise<void>;
  enqueueCorrection(payload: ReportCorrectPayload): Promise<void>;
}

export async function listEditorialPolicies(db: Database) {
  const policies = await db
    .select()
    .from(editorialPolicies)
    .orderBy(desc(editorialPolicies.isActive), editorialPolicies.category);

  return {
    policies,
    globalKillSwitchEngaged: policies.some((policy) => policy.isActive && policy.globalKillSwitch),
  };
}

export async function updateEditorialPolicy(
  db: Database,
  adminUserId: string,
  policyId: string,
  patch: {
    minimumEvidenceLevel?: string;
    automaticPublishEnabled?: boolean;
    requiresManualReview?: boolean;
    isActive?: boolean;
  },
) {
  const [existing] = await db
    .select()
    .from(editorialPolicies)
    .where(eq(editorialPolicies.id, policyId))
    .limit(1);

  if (!existing) {
    throw new NotFoundError("EditorialPolicy", policyId);
  }

  const [updated] = await db
    .update(editorialPolicies)
    .set({ ...patch, updatedAt: utcNow() })
    .where(eq(editorialPolicies.id, policyId))
    .returning();

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "policy.update",
    resourceType: "editorial_policy",
    resourceId: policyId,
    metadata: { category: existing.category, ...patch },
  });

  return { policy: updated };
}

/**
 * Engages or releases the global automatic-publishing kill switch (FR-OPS-007).
 * It is applied to every policy row so no category can keep publishing on its own.
 */
export async function setGlobalKillSwitch(
  db: Database,
  adminUserId: string,
  engaged: boolean,
  reason: string,
) {
  const trimmed = reason.trim();
  if (trimmed.length === 0) {
    throw new ValidationError("A reason is required to change the global kill switch");
  }

  await db.update(editorialPolicies).set({ globalKillSwitch: engaged, updatedAt: utcNow() });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: engaged ? "policy.kill_switch.engage" : "policy.kill_switch.release",
    resourceType: "editorial_policy",
    resourceId: "global",
    metadata: { engaged, reason: trimmed },
  });

  return listEditorialPolicies(db);
}

/**
 * Queues a manual publication (FR-PUBLISH-009).
 * Eligibility is checked here so the administrator gets immediate, specific feedback, and
 * checked again by the worker at publish time, where it is authoritative.
 */
export async function requestManualPublish(
  db: Database,
  enqueuer: ReportPublishEnqueuer,
  adminUserId: string,
  reportId: string,
) {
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
    trigger: "manual",
    reportStatus: report.editorialStatus,
  });

  if (!decision.allowed) {
    const detail = decision.blockingFindings
      .map((item) => `${item.code}: ${item.message}`)
      .join(" | ");
    throw new ValidationError(detail ? `${decision.reason} — ${detail}` : decision.reason);
  }

  await enqueuer.enqueuePublish({ reportId, trigger: "manual" });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "report.publish.request",
    resourceType: "report",
    resourceId: reportId,
    metadata: { trigger: "manual" },
  });

  return { queued: true, reason: decision.reason, validation };
}

/** Queues a correction to a published article (Flow E, FR-CORRECT-003). */
export async function requestCorrection(
  db: Database,
  enqueuer: ReportPublishEnqueuer,
  adminUserId: string,
  reportId: string,
  input: { correctionReason: string; title?: string; summary?: string; body?: string },
) {
  const [report] = await db
    .select({ id: reports.id, editorialStatus: reports.editorialStatus })
    .from(reports)
    .where(eq(reports.id, reportId))
    .limit(1);

  if (!report) {
    throw new NotFoundError("Report", reportId);
  }
  if (report.editorialStatus !== "PUBLISHED" && report.editorialStatus !== "CORRECTED") {
    throw new ValidationError(
      `Only a published article can be corrected (report is ${report.editorialStatus})`,
    );
  }

  await enqueuer.enqueueCorrection({
    reportId,
    editedBy: adminUserId,
    correctionReason: input.correctionReason,
    title: input.title,
    summary: input.summary,
    body: input.body,
  });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "report.correct.request",
    resourceType: "report",
    resourceId: reportId,
    metadata: { correctionReason: input.correctionReason },
  });

  return { queued: true };
}

/**
 * Retracts a published article (Flow E, FR-PUBLISH-010, FR-CORRECT-004).
 *
 * Runs synchronously rather than through the queue: taking an inaccurate article off the
 * public site must not wait on a worker being alive. The publication is marked unpublished,
 * which removes it from every public endpoint immediately.
 */
export async function retractArticle(
  db: Database,
  adminUserId: string,
  reportId: string,
  retractionReason: string,
) {
  const reason = retractionReason.trim();
  if (reason.length === 0) {
    throw new ValidationError("A retraction reason is required");
  }

  const [report] = await db.select().from(reports).where(eq(reports.id, reportId)).limit(1);
  if (!report) {
    throw new NotFoundError("Report", reportId);
  }

  const nextStatus = assertReportTransition(report.editorialStatus as ReportStatus, "RETRACTED");
  const now = utcNow();

  await db.transaction(async (tx) => {
    // Preserve the text readers saw, together with the reason it was withdrawn.
    await tx.insert(reportRevisions).values({
      reportId,
      title: report.title,
      summary: report.summary,
      body: report.body,
      revisionReason: clampExcerpt(reason, 500),
      revisionType: "retraction",
      editedBy: adminUserId,
    });

    await tx
      .update(reports)
      .set({
        editorialStatus: nextStatus,
        publicationStatus: "RETRACTED",
        rejectionReason: clampExcerpt(reason, 500),
        updatedAt: now,
      })
      .where(eq(reports.id, reportId));

    await tx
      .update(publications)
      .set({ status: "UNPUBLISHED", unpublishedAt: now, updatedAt: now })
      .where(and(eq(publications.reportId, reportId), eq(publications.platform, WEBSITE_PLATFORM)));
  });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "report.retract",
    resourceType: "report",
    resourceId: reportId,
    metadata: { reason },
  });

  return { retracted: true, editorialStatus: nextStatus, unpublishedAt: now };
}

export async function getPublicationState(db: Database, reportId: string) {
  const [publication] = await db
    .select()
    .from(publications)
    .where(and(eq(publications.reportId, reportId), eq(publications.platform, WEBSITE_PLATFORM)))
    .limit(1);

  return { publication: publication ?? null };
}
