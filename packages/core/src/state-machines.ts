import { InvalidStateTransitionError } from "./errors";

export const NEWS_ITEM_STATUSES = [
  "COLLECTED",
  "NORMALIZED",
  "CLASSIFIED",
  "LINKED_TO_STORY",
  "PROCESSED",
  "FAILED",
  "RETRY_PENDING",
] as const;
export type NewsItemStatus = (typeof NEWS_ITEM_STATUSES)[number];

export const STORY_STATUSES = [
  "NEW",
  "PROCESSING",
  "AWAITING_EVIDENCE",
  "VERIFIED",
  "REPORT_REQUIRED",
  "REPORT_GENERATED",
  "COMPLETED",
  "NEEDS_REVIEW",
  "REJECTED",
  "MERGED",
  "ARCHIVED",
] as const;
export type StoryStatus = (typeof STORY_STATUSES)[number];

export const REPORT_STATUSES = [
  "DRAFT",
  "VALIDATING",
  "NEEDS_REVIEW",
  "APPROVED",
  "READY_TO_PUBLISH",
  "PUBLISHING",
  "PUBLISHED",
  "REJECTED",
  "FAILED",
  "RETRACTED",
  "CORRECTED",
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

const NEWS_ITEM_TRANSITIONS: Record<NewsItemStatus, readonly NewsItemStatus[]> = {
  COLLECTED: ["NORMALIZED", "FAILED", "RETRY_PENDING"],
  NORMALIZED: ["CLASSIFIED", "PROCESSED", "FAILED", "RETRY_PENDING"],
  CLASSIFIED: ["LINKED_TO_STORY", "FAILED", "RETRY_PENDING"],
  LINKED_TO_STORY: ["PROCESSED", "FAILED", "RETRY_PENDING"],
  PROCESSED: [],
  FAILED: ["RETRY_PENDING"],
  RETRY_PENDING: ["COLLECTED", "NORMALIZED", "CLASSIFIED", "LINKED_TO_STORY", "FAILED"],
};

const STORY_TRANSITIONS: Record<StoryStatus, readonly StoryStatus[]> = {
  NEW: ["PROCESSING", "NEEDS_REVIEW", "MERGED", "ARCHIVED"],
  PROCESSING: ["AWAITING_EVIDENCE", "VERIFIED", "NEEDS_REVIEW", "REJECTED", "MERGED", "ARCHIVED"],
  AWAITING_EVIDENCE: ["VERIFIED", "NEEDS_REVIEW", "REJECTED", "MERGED", "ARCHIVED"],
  VERIFIED: ["REPORT_REQUIRED", "NEEDS_REVIEW", "MERGED", "ARCHIVED"],
  REPORT_REQUIRED: ["REPORT_GENERATED", "NEEDS_REVIEW", "REJECTED", "MERGED"],
  // Back to PROCESSING when new coverage arrives for a story we have already written about.
  // A story does not stop developing because an article exists: the alternative is that late
  // coverage opens a parallel story and we publish twice about one event.
  REPORT_GENERATED: ["COMPLETED", "PROCESSING", "NEEDS_REVIEW", "REJECTED", "ARCHIVED"],
  COMPLETED: ["PROCESSING", "ARCHIVED"],
  NEEDS_REVIEW: ["VERIFIED", "REPORT_REQUIRED", "REJECTED", "MERGED", "ARCHIVED"],
  REJECTED: ["ARCHIVED"],
  MERGED: ["ARCHIVED"],
  ARCHIVED: [],
};

const REPORT_TRANSITIONS: Record<ReportStatus, readonly ReportStatus[]> = {
  DRAFT: ["VALIDATING", "NEEDS_REVIEW", "REJECTED"],
  VALIDATING: ["NEEDS_REVIEW", "APPROVED", "READY_TO_PUBLISH", "FAILED", "REJECTED"],
  // Re-validation is legitimate while a report sits in the review queue.
  NEEDS_REVIEW: ["APPROVED", "REJECTED", "DRAFT", "VALIDATING"],
  // New or conflicting evidence can pull an approved report back into review.
  APPROVED: ["READY_TO_PUBLISH", "PUBLISHING", "REJECTED", "NEEDS_REVIEW"],
  READY_TO_PUBLISH: ["PUBLISHING", "FAILED", "NEEDS_REVIEW"],
  PUBLISHING: ["PUBLISHED", "FAILED"],
  PUBLISHED: ["CORRECTED", "RETRACTED"],
  REJECTED: [],
  FAILED: ["VALIDATING", "READY_TO_PUBLISH", "NEEDS_REVIEW"],
  RETRACTED: [],
  CORRECTED: ["CORRECTED", "RETRACTED"],
};

function canTransition<T extends string>(table: Record<T, readonly T[]>, from: T, to: T): boolean {
  return table[from].includes(to);
}

function assertTransition<T extends string>(
  entity: string,
  table: Record<T, readonly T[]>,
  from: T,
  to: T,
): T {
  if (!canTransition(table, from, to)) {
    throw new InvalidStateTransitionError(entity, from, to);
  }
  return to;
}

export function canTransitionNewsItem(from: NewsItemStatus, to: NewsItemStatus): boolean {
  return canTransition(NEWS_ITEM_TRANSITIONS, from, to);
}

export function assertNewsItemTransition(from: NewsItemStatus, to: NewsItemStatus): NewsItemStatus {
  return assertTransition("NewsItem", NEWS_ITEM_TRANSITIONS, from, to);
}

export function canTransitionStory(from: StoryStatus, to: StoryStatus): boolean {
  return canTransition(STORY_TRANSITIONS, from, to);
}

export function assertStoryTransition(from: StoryStatus, to: StoryStatus): StoryStatus {
  return assertTransition("Story", STORY_TRANSITIONS, from, to);
}

export function canTransitionReport(from: ReportStatus, to: ReportStatus): boolean {
  return canTransition(REPORT_TRANSITIONS, from, to);
}

export function assertReportTransition(from: ReportStatus, to: ReportStatus): ReportStatus {
  return assertTransition("Report", REPORT_TRANSITIONS, from, to);
}
