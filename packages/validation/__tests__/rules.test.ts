import { describe, expect, it } from "vitest";
import {
  MAX_VERBATIM_RUN_WORDS,
  NON_OVERRIDABLE_CODES,
  longestVerbatimRun,
  runReportValidationRules,
  type EvidenceReference,
  type ReportDraft,
  type ReportValidationContext,
} from "../src";

const EVIDENCE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVIDENCE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const UNKNOWN_EVIDENCE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function evidenceRef(overrides: Partial<EvidenceReference> = {}): EvidenceReference {
  return {
    evidenceId: EVIDENCE_A,
    newsItemId: "11111111-1111-4111-8111-111111111111",
    sourceId: "22222222-2222-4222-8222-222222222222",
    sourceName: "BBC Sport",
    evidenceLevel: "strong",
    sourceIndependenceGroup: "source:bbc",
    claimText: "Arsenal have agreed a fee with Real Sociedad.",
    permittedExcerpt: "Arsenal have agreed a fee with Real Sociedad for the Spain midfielder.",
    ...overrides,
  };
}

function context(overrides: Partial<ReportValidationContext> = {}): ReportValidationContext {
  return {
    storyId: "33333333-3333-4333-8333-333333333333",
    storyStatus: "VERIFIED",
    storyCategory: "transfers",
    storyImportanceScore: 70,
    transferStage: "negotiations",
    verificationLevel: "strong",
    independentSourceCount: 2,
    evidence: [
      evidenceRef(),
      evidenceRef({
        evidenceId: EVIDENCE_B,
        sourceName: "The Guardian",
        sourceIndependenceGroup: "source:guardian",
        permittedExcerpt: "The Guardian understands the clubs are close to terms.",
      }),
    ],
    policy: {
      category: "transfers",
      minimumEvidenceLevel: "strong",
      minimumImportanceScore: 50,
      maxPublishesPerHour: null,
      automaticPublishEnabled: true,
      requiresManualReview: false,
      globalKillSwitch: false,
      isActive: true,
    },
    recentAutoPublishCount: 0,
    existingReports: [],
    ...overrides,
  };
}

function draft(overrides: Partial<ReportDraft> = {}): ReportDraft {
  return {
    title: "Arsenal in talks with Real Sociedad over midfielder",
    slug: "arsenal-in-talks-with-real-sociedad-over-midfielder",
    summary:
      "Arsenal are reported to be in discussions with Real Sociedad about a move for their Spain midfielder, according to two outlets.",
    body: `Arsenal are said to be holding discussions with Real Sociedad about a possible move for their Spain international, according to reporting from two separate outlets this week.

Neither club has commented publicly, and no agreement has been announced. The talks are described as ongoing rather than concluded, and the reported figures vary between the outlets covering the story.

Any move would still require the clubs to settle on a structure for the payment, and a deal of this kind would normally take several more days to resolve. Supporters should treat the reported timeline with caution until one of the clubs says something on the record about where the discussions stand today.`,
    category: "transfers",
    reportType: "transfer_update",
    // negotiations + strong evidence caps confirmation at "attributed_report" (BR-002).
    confirmationStatus: "attributed_report",
    claims: [
      {
        text: "Arsenal are in discussions with Real Sociedad.",
        evidenceIds: [EVIDENCE_A, EVIDENCE_B],
      },
    ],
    ...overrides,
  };
}

describe("evidence grounding (FR-AI-006, BR-005)", () => {
  it("accepts a well-formed draft citing real evidence", () => {
    const result = runReportValidationRules(context(), draft());
    expect(result.findings).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.autoPublishEligible).toBe(true);
  });

  it("rejects a fabricated evidence reference and blocks manual approval", () => {
    const result = runReportValidationRules(
      context(),
      draft({
        claims: [{ text: "An invented claim.", evidenceIds: [UNKNOWN_EVIDENCE] }],
      }),
    );

    expect(result.valid).toBe(false);
    expect(result.approvable).toBe(false);
    expect(result.findings.map((item) => item.code)).toContain("UNKNOWN_EVIDENCE_REFERENCE");
  });

  it("rejects a claim that cites no evidence at all", () => {
    const result = runReportValidationRules(
      context(),
      draft({ claims: [{ text: "An unsupported claim.", evidenceIds: [] }] }),
    );
    expect(result.findings.map((item) => item.code)).toContain("UNSUPPORTED_CLAIM");
    expect(result.approvable).toBe(false);
  });

  it("rejects a report when the story has no evidence (FR-PUBLISH-011)", () => {
    const result = runReportValidationRules(context({ evidence: [] }), draft());
    expect(result.findings.map((item) => item.code)).toContain("NO_SOURCE_REFERENCES");
    expect(result.approvable).toBe(false);
  });
});

describe("transfer rumour safety (BR-002)", () => {
  it("rejects a confirmation status stronger than the evidence supports", () => {
    const result = runReportValidationRules(
      context({ transferStage: "rumor", verificationLevel: "weak" }),
      draft({ confirmationStatus: "official" }),
    );

    expect(result.findings.map((item) => item.code)).toContain("CONFIRMATION_OVERSTATED");
    expect(result.approvable).toBe(false);
  });

  it("rejects a headline asserting a completed transfer for a rumour", () => {
    const result = runReportValidationRules(
      context({ transferStage: "rumor", verificationLevel: "moderate" }),
      draft({
        title: "Arsenal have signed Real Sociedad midfielder in a surprise deal",
        confirmationStatus: "rumor",
      }),
    );

    expect(result.findings.map((item) => item.code)).toContain("RUMOR_WORDED_AS_CONFIRMED");
    expect(result.approvable).toBe(false);
  });

  it("allows hedged body wording that attributes the claim to an outlet", () => {
    const result = runReportValidationRules(
      context({ transferStage: "agreement", verificationLevel: "strong" }),
      draft({
        confirmationStatus: "attributed_report",
        body: draft().body.replace(
          "Neither club has commented publicly",
          "According to the BBC the player have signed terms, though neither club has commented publicly",
        ),
      }),
    );

    expect(result.findings.map((item) => item.code)).not.toContain("RUMOR_WORDED_AS_CONFIRMED");
  });

  it("permits confirmed wording once the evidence is official", () => {
    const result = runReportValidationRules(
      context({ transferStage: "official", verificationLevel: "official" }),
      draft({
        title: "Arsenal have signed the Real Sociedad midfielder on a long-term deal",
        confirmationStatus: "official",
      }),
    );

    expect(result.findings.map((item) => item.code)).not.toContain("RUMOR_WORDED_AS_CONFIRMED");
    expect(result.confirmationCeiling).toBe("official");
  });
});

describe("originality (FR-AI-010, BR-006)", () => {
  it("detects a long verbatim run copied from a source excerpt", () => {
    const excerpt =
      "The midfielder travelled to London on Tuesday evening to complete the final stages of his proposed move.";
    const result = runReportValidationRules(
      context({ evidence: [evidenceRef({ permittedExcerpt: excerpt })] }),
      draft({
        body: `${draft().body}\n\n${excerpt}`,
        claims: [{ text: "A claim.", evidenceIds: [EVIDENCE_A] }],
      }),
    );

    expect(result.findings.map((item) => item.code)).toContain("COPIED_SOURCE_TEXT");
    expect(result.approvable).toBe(false);
  });

  it("measures the longest shared run between body and excerpt", () => {
    const run = longestVerbatimRun(
      "the player travelled to london on tuesday evening before training",
      "we understand the player travelled to london on tuesday evening",
    );
    expect(run.join(" ")).toBe("the player travelled to london on tuesday evening");
    expect(run.length).toBeLessThan(MAX_VERBATIM_RUN_WORDS);
  });

  it("does not flag an original summary that shares only short phrases", () => {
    const result = runReportValidationRules(context(), draft());
    expect(result.findings.map((item) => item.code)).not.toContain("COPIED_SOURCE_TEXT");
  });
});

describe("length bounds and required fields", () => {
  it("rejects a headline that is too short", () => {
    const result = runReportValidationRules(context(), draft({ title: "Arsenal news" }));
    expect(result.findings.map((item) => item.code)).toContain("TITLE_LENGTH");
  });

  it("rejects a body that is too short", () => {
    const result = runReportValidationRules(context(), draft({ body: "Too short." }));
    expect(result.findings.map((item) => item.code)).toContain("BODY_LENGTH");
  });

  it("rejects a draft missing a required field", () => {
    const result = runReportValidationRules(context(), draft({ summary: "   " }));
    const codes = result.findings.map((item) => item.code);
    expect(codes).toContain("MISSING_FIELD");
    expect(result.approvable).toBe(false);
  });
});

describe("duplicate detection", () => {
  it("rejects a report reusing an existing slug for the same story", () => {
    const result = runReportValidationRules(
      context({
        existingReports: [
          {
            id: "report-1",
            title: "A completely different headline about something else",
            slug: "arsenal-in-talks-with-real-sociedad-over-midfielder",
            status: "PUBLISHED",
          },
        ],
      }),
      draft(),
    );
    expect(result.findings.map((item) => item.code)).toContain("DUPLICATE_REPORT");
  });

  it("rejects a near-identical headline for the same story", () => {
    const result = runReportValidationRules(
      context({
        existingReports: [
          {
            id: "report-1",
            title: "Arsenal in talks with Real Sociedad over the midfielder",
            slug: "some-other-slug",
            status: "NEEDS_REVIEW",
          },
        ],
      }),
      draft(),
    );
    expect(result.findings.map((item) => item.code)).toContain("DUPLICATE_REPORT");
  });

  it("ignores rejected and retracted reports when detecting duplicates", () => {
    const result = runReportValidationRules(
      context({
        existingReports: [
          {
            id: "report-1",
            title: "Arsenal in talks with Real Sociedad over midfielder",
            slug: "arsenal-in-talks-with-real-sociedad-over-midfielder",
            status: "REJECTED",
          },
        ],
      }),
      draft(),
    );
    expect(result.findings.map((item) => item.code)).not.toContain("DUPLICATE_REPORT");
  });
});

describe("editorial policy (BR-001, FR-EDITORIAL-007/008)", () => {
  it("blocks automation but still allows approval when manual review is required", () => {
    const result = runReportValidationRules(
      context({
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "strong",
          minimumImportanceScore: 50,
          maxPublishesPerHour: null,
          automaticPublishEnabled: true,
          requiresManualReview: true,
          globalKillSwitch: false,
          isActive: true,
        },
      }),
      draft(),
    );

    expect(result.autoPublishEligible).toBe(false);
    expect(result.approvable).toBe(true);
    expect(result.findings.map((item) => item.code)).toContain("POLICY_MANUAL_REVIEW");
  });

  it("blocks automation when evidence is below the configured minimum", () => {
    const result = runReportValidationRules(
      context({
        verificationLevel: "moderate",
        transferStage: "negotiations",
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "official",
          minimumImportanceScore: 50,
          maxPublishesPerHour: null,
          automaticPublishEnabled: true,
          requiresManualReview: false,
          globalKillSwitch: false,
          isActive: true,
        },
      }),
      draft({ confirmationStatus: "attributed_report" }),
    );

    expect(result.autoPublishEligible).toBe(false);
    expect(result.findings.map((item) => item.code)).toContain("POLICY_EVIDENCE_THRESHOLD");
  });

  it("holds a well-evidenced but minor story back from the front page", () => {
    // True, checkable, and still not worth publishing unattended.
    const result = runReportValidationRules(
      context({
        storyImportanceScore: 31,
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "strong",
          minimumImportanceScore: 60,
          maxPublishesPerHour: null,
          automaticPublishEnabled: true,
          requiresManualReview: false,
          globalKillSwitch: false,
          isActive: true,
        },
      }),
      draft(),
    );

    expect(result.autoPublishEligible).toBe(false);
    expect(result.findings.map((item) => item.code)).toContain("POLICY_IMPORTANCE_THRESHOLD");
    // Still an editor's call to make, not a factual defect.
    expect(result.approvable).toBe(true);
  });

  it("publishes a story that clears the importance floor", () => {
    const result = runReportValidationRules(
      context({
        storyImportanceScore: 72,
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "strong",
          minimumImportanceScore: 60,
          maxPublishesPerHour: null,
          automaticPublishEnabled: true,
          requiresManualReview: false,
          globalKillSwitch: false,
          isActive: true,
        },
      }),
      draft(),
    );

    expect(result.findings.map((item) => item.code)).not.toContain("POLICY_IMPORTANCE_THRESHOLD");
    expect(result.autoPublishEligible).toBe(true);
  });

  it("stops publishing once the category has hit its hourly ceiling", () => {
    // The circuit breaker: a flooding feed, or a grouping bug that splits one event into many
    // stories, must not be able to take the whole front page.
    const result = runReportValidationRules(
      context({
        recentAutoPublishCount: 4,
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "strong",
          minimumImportanceScore: 50,
          maxPublishesPerHour: 4,
          automaticPublishEnabled: true,
          requiresManualReview: false,
          globalKillSwitch: false,
          isActive: true,
        },
      }),
      draft(),
    );

    expect(result.autoPublishEligible).toBe(false);
    expect(result.findings.map((item) => item.code)).toContain("POLICY_RATE_LIMIT");
  });

  it("keeps publishing while the category is below its ceiling", () => {
    const result = runReportValidationRules(
      context({
        recentAutoPublishCount: 3,
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "strong",
          minimumImportanceScore: 50,
          maxPublishesPerHour: 4,
          automaticPublishEnabled: true,
          requiresManualReview: false,
          globalKillSwitch: false,
          isActive: true,
        },
      }),
      draft(),
    );

    expect(result.findings.map((item) => item.code)).not.toContain("POLICY_RATE_LIMIT");
    expect(result.autoPublishEligible).toBe(true);
  });

  it("applies no ceiling when the category has none configured", () => {
    const result = runReportValidationRules(
      context({
        recentAutoPublishCount: 500,
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "strong",
          minimumImportanceScore: 50,
          maxPublishesPerHour: null,
          automaticPublishEnabled: true,
          requiresManualReview: false,
          globalKillSwitch: false,
          isActive: true,
        },
      }),
      draft(),
    );

    expect(result.findings.map((item) => item.code)).not.toContain("POLICY_RATE_LIMIT");
  });

  it("blocks automation while the global kill switch is engaged", () => {
    const result = runReportValidationRules(
      context({
        policy: {
          category: "transfers",
          minimumEvidenceLevel: "strong",
          minimumImportanceScore: 50,
          maxPublishesPerHour: null,
          automaticPublishEnabled: true,
          requiresManualReview: false,
          globalKillSwitch: true,
          isActive: true,
        },
      }),
      draft(),
    );

    expect(result.autoPublishEligible).toBe(false);
    expect(result.findings.map((item) => item.code)).toContain("POLICY_KILL_SWITCH");
  });

  it("requires manual review when no policy exists for the category", () => {
    const result = runReportValidationRules(context({ policy: null }), draft());
    expect(result.autoPublishEligible).toBe(false);
    expect(result.approvable).toBe(true);
  });

  it("blocks a report whose story was rejected", () => {
    const result = runReportValidationRules(context({ storyStatus: "REJECTED" }), draft());
    expect(result.valid).toBe(false);
    expect(result.findings.map((item) => item.code)).toContain("STORY_BLOCKED");
  });
});

describe("override policy", () => {
  it("treats AI reviewer findings as advisory only", () => {
    const result = runReportValidationRules(context(), draft(), [
      {
        code: "AI_REVIEW_FAILED",
        severity: "warning",
        message: "AI reviewer flagged an unsupported statement.",
        quote: null,
      },
    ]);

    expect(result.autoPublishEligible).toBe(false);
    expect(result.approvable).toBe(true);
    expect(result.valid).toBe(true);
  });

  it("never marks an integrity failure overridable", () => {
    for (const code of NON_OVERRIDABLE_CODES) {
      expect(NON_OVERRIDABLE_CODES.has(code)).toBe(true);
    }
    expect(NON_OVERRIDABLE_CODES.has("POLICY_MANUAL_REVIEW")).toBe(false);
    expect(NON_OVERRIDABLE_CODES.has("AI_REVIEW_FAILED")).toBe(false);
  });
});

describe("markup in generated text (NFR-SEC-009)", () => {
  it("refuses a draft whose body contains an HTML tag", () => {
    const result = runReportValidationRules(
      context(),
      draft({
        body: `Arsenal are said to be holding discussions with Real Sociedad about a possible move for their Spain international, according to <b>two separate outlets</b> this week.

Neither club has commented publicly, and no agreement has been announced. The talks are described as ongoing rather than concluded, and the reported figures vary between the outlets covering the story.

Any move would still require the clubs to settle on a structure for the payment, and a deal of this kind would normally take several more days to resolve. Supporters should treat the reported timeline with caution until one of the clubs says something on the record.`,
      }),
    );

    const finding = result.findings.find((item) => item.code === "UNSAFE_MARKUP");
    expect(finding?.severity).toBe("error");
    expect(finding?.quote).toBe("<b>");
    expect(result.valid).toBe(false);
  });

  it("refuses a script tag in the headline and cannot be overridden", () => {
    const result = runReportValidationRules(
      context(),
      draft({ title: "Arsenal confirm signing<script>alert(1)</script>" }),
    );

    expect(result.findings.some((item) => item.code === "UNSAFE_MARKUP")).toBe(true);
    expect(NON_OVERRIDABLE_CODES.has("UNSAFE_MARKUP")).toBe(true);
    expect(result.approvable).toBe(false);
  });

  it("refuses a javascript: URL and a markdown link", () => {
    const withScheme = runReportValidationRules(
      context(),
      draft({
        summary:
          "Arsenal are reported to be in talks, see javascript:alert(1) for the full story from the outlets covering it.",
      }),
    );
    expect(withScheme.findings.some((item) => item.code === "UNSAFE_MARKUP")).toBe(true);

    const withLink = runReportValidationRules(
      context(),
      draft({
        summary:
          "Arsenal are reported to be in discussions with Real Sociedad [see the report](https://evil.example.com) about a move for their midfielder.",
      }),
    );
    expect(withLink.findings.some((item) => item.code === "UNSAFE_MARKUP")).toBe(true);
  });

  it("refuses an HTML entity rather than rendering it", () => {
    const result = runReportValidationRules(
      context(),
      draft({ title: "Arsenal &amp; Spurs both chase the Spain midfielder" }),
    );
    expect(result.findings.some((item) => item.code === "UNSAFE_MARKUP")).toBe(true);
  });

  it("leaves ordinary punctuation and comparisons alone", () => {
    const result = runReportValidationRules(
      context(),
      draft({
        summary:
          'Arsenal are reported to be in discussions about a move for the "Spain midfielder", with a fee of under 40m suggested by two outlets.',
      }),
    );
    expect(result.findings.some((item) => item.code === "UNSAFE_MARKUP")).toBe(false);
  });
});
