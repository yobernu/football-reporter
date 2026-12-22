import type { EvidenceLevel } from "./domain";
import { normalizeAlias } from "./utils";

/**
 * Evidence levels ranked from strongest to weakest for comparison purposes.
 * `conflicting` is handled separately because it is a blocker, not a rank.
 */
const EVIDENCE_RANK: Record<EvidenceLevel, number> = {
  official: 4,
  strong: 3,
  moderate: 2,
  weak: 1,
  conflicting: 0,
};

export interface IndependenceGroupInput {
  sourceId: string;
  /**
   * The outlet a report attributes its information to ("according to Sky Sports").
   * Syndicated rewrites of the same original report share this value (BR-003).
   */
  attributedOutlet?: string | null;
  /** True when the news item itself is the official announcement (club/league feed). */
  isOfficialAnnouncement?: boolean;
}

/**
 * Derives the independence group that an evidence record belongs to.
 * Items tracing back to the same originating report share a group, so repeated syndication
 * can never inflate the independent-source count (BR-003, FR-EVIDENCE-006).
 */
export function deriveSourceIndependenceGroup(input: IndependenceGroupInput): string {
  if (input.isOfficialAnnouncement) {
    return `official:${input.sourceId}`;
  }
  const outlet = input.attributedOutlet?.trim();
  if (outlet) {
    const normalized = normalizeAlias(outlet);
    if (normalized) {
      return `origin:${normalized}`;
    }
  }
  return `source:${input.sourceId}`;
}

export interface EvidenceSummaryInput {
  evidenceLevel: EvidenceLevel;
  sourceIndependenceGroup: string;
  confidence?: number;
}

export interface VerificationSummary {
  verificationStatus: EvidenceLevel;
  /** Count of distinct independence groups backing non-weak claims. */
  independentSourceCount: number;
  independentGroups: string[];
  hasOfficialSource: boolean;
  hasConflict: boolean;
  /** False for weak, moderate, and conflicting evidence (FR-EVIDENCE-009). */
  autoPublishEligible: boolean;
  reason: string;
}

/**
 * Collapses evidence records into a story-level verification status.
 * Independence groups, not record counts, decide corroboration.
 */
export function summarizeVerification(
  records: readonly EvidenceSummaryInput[],
): VerificationSummary {
  if (records.length === 0) {
    return {
      verificationStatus: "weak",
      independentSourceCount: 0,
      independentGroups: [],
      hasOfficialSource: false,
      hasConflict: false,
      autoPublishEligible: false,
      reason: "No evidence has been extracted for this story yet.",
    };
  }

  const hasConflict = records.some((record) => record.evidenceLevel === "conflicting");
  const hasOfficialSource = records.some((record) => record.evidenceLevel === "official");

  const corroboratingGroups = new Set(
    records
      .filter((record) => EVIDENCE_RANK[record.evidenceLevel] >= EVIDENCE_RANK.moderate)
      .map((record) => record.sourceIndependenceGroup),
  );
  const independentGroups = [...corroboratingGroups].toSorted();
  const independentSourceCount = independentGroups.length;

  const bestLevel = records.reduce<EvidenceLevel>((best, record) => {
    return EVIDENCE_RANK[record.evidenceLevel] > EVIDENCE_RANK[best] ? record.evidenceLevel : best;
  }, "conflicting");

  if (hasConflict) {
    return {
      verificationStatus: "conflicting",
      independentSourceCount,
      independentGroups,
      hasOfficialSource,
      hasConflict,
      autoPublishEligible: false,
      reason: "Sources materially conflict; manual editorial review is required.",
    };
  }

  if (hasOfficialSource) {
    return {
      verificationStatus: "official",
      independentSourceCount,
      independentGroups,
      hasOfficialSource,
      hasConflict,
      autoPublishEligible: true,
      reason: "Backed by an official announcement.",
    };
  }

  if (bestLevel === "strong" && independentSourceCount >= 2) {
    return {
      verificationStatus: "strong",
      independentSourceCount,
      independentGroups,
      hasOfficialSource,
      hasConflict,
      autoPublishEligible: true,
      reason: `Corroborated by ${independentSourceCount} independent sources.`,
    };
  }

  if (bestLevel === "strong") {
    return {
      verificationStatus: "moderate",
      independentSourceCount,
      independentGroups,
      hasOfficialSource,
      hasConflict,
      autoPublishEligible: false,
      reason:
        "Strong reporting from a single originating source; syndicated rewrites do not corroborate it.",
    };
  }

  if (bestLevel === "moderate" && independentSourceCount >= 2) {
    return {
      verificationStatus: "moderate",
      independentSourceCount,
      independentGroups,
      hasOfficialSource,
      hasConflict,
      autoPublishEligible: false,
      reason: `Moderate reporting from ${independentSourceCount} independent sources.`,
    };
  }

  return {
    verificationStatus: "weak",
    independentSourceCount,
    independentGroups,
    hasOfficialSource,
    hasConflict,
    autoPublishEligible: false,
    reason: "Insufficient independent corroboration.",
  };
}
