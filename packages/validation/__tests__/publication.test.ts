import { describe, expect, it } from "vitest";
import {
  evaluatePublicationEligibility,
  reconcilePublicationState,
  type ReportValidationResult,
} from "../src";

function validation(overrides: Partial<ReportValidationResult> = {}): ReportValidationResult {
  return {
    valid: true,
    autoPublishEligible: true,
    approvable: true,
    findings: [],
    confirmationCeiling: "reported",
    ...overrides,
  };
}

describe("publication eligibility (BR-001)", () => {
  it("allows automatic publishing only when nothing at all was raised", () => {
    const decision = evaluatePublicationEligibility(validation(), {
      trigger: "automatic",
      reportStatus: "READY_TO_PUBLISH",
    });
    expect(decision.allowed).toBe(true);
  });

  it("blocks automatic publishing on a policy warning", () => {
    const decision = evaluatePublicationEligibility(
      validation({
        autoPublishEligible: false,
        findings: [
          {
            code: "POLICY_MANUAL_REVIEW",
            severity: "warning",
            message: "Manual review required.",
            quote: null,
          },
        ],
      }),
      { trigger: "automatic", reportStatus: "READY_TO_PUBLISH" },
    );

    expect(decision.allowed).toBe(false);
    expect(decision.blockingFindings).toHaveLength(1);
  });

  it("lets an administrator publish past a policy warning", () => {
    const decision = evaluatePublicationEligibility(
      validation({
        autoPublishEligible: false,
        findings: [
          {
            code: "POLICY_KILL_SWITCH",
            severity: "warning",
            message: "Kill switch engaged.",
            quote: null,
          },
        ],
      }),
      { trigger: "manual", reportStatus: "READY_TO_PUBLISH" },
    );

    expect(decision.allowed).toBe(true);
  });

  it("never lets an administrator publish past an integrity failure", () => {
    const decision = evaluatePublicationEligibility(
      validation({
        valid: false,
        autoPublishEligible: false,
        approvable: false,
        findings: [
          {
            code: "UNKNOWN_EVIDENCE_REFERENCE",
            severity: "error",
            message: "Fabricated citation.",
            quote: null,
          },
        ],
      }),
      { trigger: "manual", reportStatus: "READY_TO_PUBLISH" },
    );

    expect(decision.allowed).toBe(false);
    expect(decision.blockingFindings).toHaveLength(1);
  });

  it("refuses to publish a report that was never approved", () => {
    for (const status of ["DRAFT", "NEEDS_REVIEW", "REJECTED", "RETRACTED"]) {
      const decision = evaluatePublicationEligibility(validation(), {
        trigger: "manual",
        reportStatus: status,
      });
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toContain("not publishable");
    }
  });

  it("allows a retry of a report left mid-publish", () => {
    const decision = evaluatePublicationEligibility(validation(), {
      trigger: "automatic",
      reportStatus: "PUBLISHING",
    });
    expect(decision.allowed).toBe(true);
  });
});

describe("publication reconciliation (BR-008)", () => {
  it("creates a publication when none exists", () => {
    expect(reconcilePublicationState(null).action).toBe("CREATE");
  });

  it("reuses an already-live publication instead of creating a second article", () => {
    const result = reconcilePublicationState({
      status: "PUBLISHED",
      publishedAt: new Date(),
      unpublishedAt: null,
    });
    expect(result.action).toBe("REUSE");
  });

  it("completes a publication whose outcome was left uncertain", () => {
    const result = reconcilePublicationState({
      status: "PUBLISHED",
      publishedAt: null,
      unpublishedAt: null,
    });
    expect(result.action).toBe("REPUBLISH");
    expect(result.reason).toContain("uncertain");
  });

  it("retries a failed publication in place", () => {
    const result = reconcilePublicationState({
      status: "FAILED",
      publishedAt: null,
      unpublishedAt: null,
    });
    expect(result.action).toBe("REPUBLISH");
  });

  it("republishes in place after an unpublish rather than duplicating", () => {
    const result = reconcilePublicationState({
      status: "UNPUBLISHED",
      publishedAt: new Date(),
      unpublishedAt: new Date(),
    });
    expect(result.action).toBe("REPUBLISH");
  });
});
