import { clampExcerpt } from "@football-reporter/core";
import { reportRevisions, reports, eq } from "@football-reporter/database";

/** The database handle inside a transaction, as Drizzle hands it to the callback. */
type Tx = Parameters<
  Parameters<import("@football-reporter/database").Database["transaction"]>[0]
>[0];

export interface ReviseReportInput {
  reportId: string;
  /** The text as readers currently see it; preserved before the new text replaces it. */
  current: { title: string; summary: string; body: string };
  next: { title?: string; summary?: string; body?: string };
  reason: string;
  /**
   * `edit` is pre-publication and stays internal. `correction` means the article was wrong and
   * is disclosed to readers. `update` means new facts arrived — not an error, so it is recorded
   * but not shown as a correction notice.
   */
  revisionType: "edit" | "correction" | "update";
  editedBy: string;
  /** Extra report columns to set in the same transaction. */
  reportFields?: Record<string, unknown>;
}

/**
 * Replaces an article's text while preserving what readers saw before it.
 *
 * Shared by the correction path and the story-update path so both are guaranteed to snapshot
 * first and swap second, in one transaction. A revision written outside the transaction that
 * changes the report could leave a correction notice pointing at text that was never published,
 * or an article silently rewritten with no record of the previous wording.
 */
export async function writeRevisionAndReplaceText(
  tx: Tx,
  input: ReviseReportInput,
): Promise<string> {
  const [revision] = await tx
    .insert(reportRevisions)
    .values({
      reportId: input.reportId,
      title: input.current.title,
      summary: input.current.summary,
      body: input.current.body,
      revisionReason: clampExcerpt(input.reason, 500),
      revisionType: input.revisionType,
      editedBy: input.editedBy,
    })
    .returning({ id: reportRevisions.id });

  if (!revision) {
    throw new Error("Failed to record report revision");
  }

  await tx
    .update(reports)
    .set({
      ...(input.next.title !== undefined ? { title: clampExcerpt(input.next.title, 200) } : {}),
      ...(input.next.summary !== undefined
        ? { summary: clampExcerpt(input.next.summary, 500) }
        : {}),
      ...(input.next.body !== undefined ? { body: input.next.body.trim() } : {}),
      ...input.reportFields,
    })
    .where(eq(reports.id, input.reportId));

  return revision.id;
}
