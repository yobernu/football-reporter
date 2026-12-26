import type {
  ConfirmationStatus,
  EvidenceLevel,
  ReportType,
  TransferStage,
} from "@football-reporter/core";

/** A rule failure that blocks publication outright; never overridable by an administrator. */
export type ValidationSeverity = "error" | "warning";

export const VALIDATION_CODES = [
  "SCHEMA_INVALID",
  "MISSING_FIELD",
  "TITLE_LENGTH",
  "SUMMARY_LENGTH",
  "BODY_LENGTH",
  "UNKNOWN_EVIDENCE_REFERENCE",
  "NO_SOURCE_REFERENCES",
  "UNSUPPORTED_CLAIM",
  "CONFIRMATION_OVERSTATED",
  "RUMOR_WORDED_AS_CONFIRMED",
  "COPIED_SOURCE_TEXT",
  "DUPLICATE_REPORT",
  "POLICY_EVIDENCE_THRESHOLD",
  "POLICY_MANUAL_REVIEW",
  "POLICY_AUTO_PUBLISH_DISABLED",
  "POLICY_KILL_SWITCH",
  "POLICY_IMPORTANCE_THRESHOLD",
  "POLICY_RATE_LIMIT",
  "STORY_BLOCKED",
  "AI_REVIEW_FAILED",
  "UNSAFE_MARKUP",
] as const;

export type ValidationCode = (typeof VALIDATION_CODES)[number];

/**
 * Codes that protect editorial integrity. An administrator may approve a report despite other
 * findings, but never despite one of these (FR-EDITORIAL-001, BR-002, BR-005).
 */
export const NON_OVERRIDABLE_CODES: ReadonlySet<ValidationCode> = new Set([
  "SCHEMA_INVALID",
  "MISSING_FIELD",
  "UNKNOWN_EVIDENCE_REFERENCE",
  "NO_SOURCE_REFERENCES",
  "UNSUPPORTED_CLAIM",
  "CONFIRMATION_OVERSTATED",
  "RUMOR_WORDED_AS_CONFIRMED",
  "COPIED_SOURCE_TEXT",
  "UNSAFE_MARKUP",
]);

export interface ValidationFinding {
  code: ValidationCode;
  severity: ValidationSeverity;
  message: string;
  /** Verbatim offending text, when the rule can point at one. */
  quote?: string | null;
}

export interface ReportValidationResult {
  /** True when no error-severity finding was raised. */
  valid: boolean;
  /** True when BR-001 permits publishing this report without a human. */
  autoPublishEligible: boolean;
  /** True when an administrator is allowed to approve despite the findings. */
  approvable: boolean;
  findings: ValidationFinding[];
  /** The strongest confirmation status the evidence and transfer stage allow. */
  confirmationCeiling: ConfirmationStatus;
}

export interface EvidenceReference {
  evidenceId: string;
  newsItemId: string;
  sourceId: string;
  sourceName: string;
  evidenceLevel: EvidenceLevel;
  sourceIndependenceGroup: string;
  claimText: string;
  /** Permitted excerpt of the originating news item, used for the copying check. */
  permittedExcerpt: string;
}

export interface EditorialPolicySnapshot {
  category: string;
  minimumEvidenceLevel: EvidenceLevel;
  /** Importance floor below which a story never auto-publishes (FR-PRIORITY-004). */
  minimumImportanceScore: number;
  /** Trailing-hour ceiling on automatic publications in this category; null means none. */
  maxPublishesPerHour: number | null;
  automaticPublishEnabled: boolean;
  requiresManualReview: boolean;
  globalKillSwitch: boolean;
  isActive: boolean;
}

export interface ReportValidationContext {
  storyId: string;
  storyStatus: string;
  storyCategory: string;
  storyImportanceScore: number;
  transferStage: TransferStage | null;
  verificationLevel: EvidenceLevel;
  independentSourceCount: number;
  evidence: readonly EvidenceReference[];
  policy: EditorialPolicySnapshot | null;
  /** Automatic publications in this category during the trailing hour, for the rate ceiling. */
  recentAutoPublishCount: number;
  /** Titles and slugs of reports that already exist for duplicate detection. */
  existingReports: ReadonlyArray<{ id: string; title: string; slug: string; status: string }>;
}

export interface ReportDraft {
  title: string;
  slug?: string;
  summary: string;
  body: string;
  category: string;
  reportType: ReportType | string;
  confirmationStatus: ConfirmationStatus;
  claims: ReadonlyArray<{ text: string; evidenceIds: readonly string[] }>;
}
