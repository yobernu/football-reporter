import {
  NotFoundError,
  ValidationError,
  WEBSITE_PLATFORM,
  assertReportTransition,
  utcNow,
  type ReportStatus,
} from "@football-reporter/core";
import { and, eq, publications, reports, type Database } from "@football-reporter/database";
import { writeRevisionAndReplaceText } from "./report-revisions";
import { revalidateReport, type RevalidateDeps } from "./revalidate-site";

export interface CorrectReportInput {
  reportId: string;
  editedBy: string;
  /** Why the article was wrong; shown to readers on the published page (FR-CORRECT-006). */
  correctionReason: string;
  title?: string;
  summary?: string;
  body?: string;
  /** Overrides for the reader-cache purge; tests inject a fetch here. */
  revalidate?: RevalidateDeps;
}

export interface CorrectReportResult {
  reportId: string;
  editorialStatus: ReportStatus;
  revisionId: string;
  publicUrl: string | null;
}

/**
 * Applies a correction to a published article (Flow E).
 *
 * The pre-correction text is kept as a revision, the article stays live, and the correction
 * reason becomes publicly visible. Corrections never silently rewrite history.
 */
export async function correctReportById(
  db: Database,
  input: CorrectReportInput,
): Promise<CorrectReportResult> {
  const reason = input.correctionReason.trim();
  if (reason.length === 0) {
    throw new ValidationError("A correction reason is required");
  }
  if (input.title === undefined && input.summary === undefined && input.body === undefined) {
    throw new ValidationError("A correction must change the title, summary, or body");
  }

  const [report] = await db.select().from(reports).where(eq(reports.id, input.reportId)).limit(1);
  if (!report) {
    throw new NotFoundError("Report", input.reportId);
  }

  const currentStatus = report.editorialStatus as ReportStatus;
  if (currentStatus !== "PUBLISHED" && currentStatus !== "CORRECTED") {
    throw new ValidationError(
      `Only a published article can be corrected (report is ${currentStatus})`,
    );
  }

  const nextStatus = assertReportTransition(currentStatus, "CORRECTED");
  const now = utcNow();

  const revisionId = await db.transaction(async (tx) =>
    writeRevisionAndReplaceText(tx, {
      reportId: input.reportId,
      // The revision preserves the text as readers saw it before the correction.
      current: { title: report.title, summary: report.summary, body: report.body },
      next: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
        ...(input.body !== undefined ? { body: input.body } : {}),
      },
      reason,
      revisionType: "correction",
      editedBy: input.editedBy,
      reportFields: {
        editorialStatus: nextStatus,
        // A corrected article stays live; only its text and notice change.
        publicationStatus: "PUBLISHED",
        generatedBy: "ai+human",
        updatedAt: now,
      },
    }),
  );

  const [publication] = await db
    .select({ publicUrl: publications.publicUrl })
    .from(publications)
    .where(
      and(eq(publications.reportId, input.reportId), eq(publications.platform, WEBSITE_PLATFORM)),
    )
    .limit(1);

  // A correction is the one change readers must not wait a cache window for: a known-wrong
  // sentence staying up for five minutes because a page has not expired is not acceptable.
  await revalidateReport(db, input.reportId, input.revalidate);

  return {
    reportId: input.reportId,
    editorialStatus: nextStatus,
    revisionId,
    publicUrl: publication?.publicUrl ?? null,
  };
}
