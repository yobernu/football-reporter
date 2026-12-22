import type { ReportValidationResult, ValidationFinding } from "./types";

/** Who asked for the publication: the pipeline, or an administrator. */
export type PublicationTrigger = "automatic" | "manual";

/** Report states from which publishing may proceed. */
const PUBLISHABLE_REPORT_STATUSES = new Set(["APPROVED", "READY_TO_PUBLISH", "PUBLISHING"]);

export interface PublicationDecision {
  allowed: boolean;
  blockingFindings: ValidationFinding[];
  reason: string;
}

/**
 * Decides whether a report may be published (BR-001).
 *
 * Automatic publication demands a completely clean validation: policy gates such as
 * "requires manual review" or the global kill switch stop the pipeline. A manual publication
 * by an administrator may pass those gates, but never an editorial-integrity failure.
 */
export function evaluatePublicationEligibility(
  validation: ReportValidationResult,
  options: { trigger: PublicationTrigger; reportStatus: string },
): PublicationDecision {
  if (!PUBLISHABLE_REPORT_STATUSES.has(options.reportStatus)) {
    return {
      allowed: false,
      blockingFindings: [],
      reason: `Report status ${options.reportStatus} is not publishable; it must be approved first.`,
    };
  }

  if (options.trigger === "automatic") {
    if (validation.autoPublishEligible) {
      return { allowed: true, blockingFindings: [], reason: "Passes every editorial rule." };
    }
    return {
      allowed: false,
      blockingFindings: validation.findings,
      reason: `Automatic publishing is blocked by ${validation.findings.length} editorial finding(s).`,
    };
  }

  if (validation.approvable) {
    return {
      allowed: true,
      blockingFindings: [],
      reason: "Administrator override: no editorial-integrity failures remain.",
    };
  }

  const blocking = validation.findings.filter((item) => item.severity === "error");
  return {
    allowed: false,
    blockingFindings: blocking,
    reason: "Editorial-integrity failures cannot be overridden by an administrator.",
  };
}

export type PublicationAction = "CREATE" | "REUSE" | "REPUBLISH";

export interface ExistingPublicationState {
  status: string;
  publishedAt: Date | null;
  unpublishedAt: Date | null;
}

export interface PublicationReconciliation {
  action: PublicationAction;
  reason: string;
}

/**
 * Reconciles the publication record before (re)publishing (BR-008).
 *
 * A retry must never blindly create a second article: an already-live publication is reused,
 * and a record whose outcome was left uncertain is completed in place. The
 * `UNIQUE(report_id, platform)` constraint is the backstop if two workers race.
 */
export function reconcilePublicationState(
  existing: ExistingPublicationState | null,
): PublicationReconciliation {
  if (!existing) {
    return { action: "CREATE", reason: "No publication record exists for this report yet." };
  }

  if (existing.status === "PUBLISHED" && existing.publishedAt !== null) {
    return { action: "REUSE", reason: "Report is already published; nothing to do." };
  }

  if (existing.status === "PUBLISHED") {
    return {
      action: "REPUBLISH",
      reason: "A previous attempt left the publication in an uncertain state; completing it.",
    };
  }

  return {
    action: "REPUBLISH",
    reason: `Existing publication is ${existing.status}; republishing in place.`,
  };
}
