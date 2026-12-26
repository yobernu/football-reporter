import {
  confirmationStatusForTransfer,
  normalizeAlias,
  toSlug,
  type ConfirmationStatus,
  type EvidenceLevel,
} from "@football-reporter/core";
import {
  NON_OVERRIDABLE_CODES,
  type ReportDraft,
  type ReportValidationContext,
  type ReportValidationResult,
  type ValidationFinding,
} from "./types";

export const TITLE_MIN_LENGTH = 20;
export const TITLE_MAX_LENGTH = 200;
export const SUMMARY_MIN_LENGTH = 50;
export const SUMMARY_MAX_LENGTH = 500;
export const BODY_MIN_LENGTH = 300;
export const BODY_MAX_LENGTH = 20_000;

/** Consecutive words copied from a source excerpt before the body counts as a reproduction. */
export const MAX_VERBATIM_RUN_WORDS = 12;

/** Titles this similar to an existing report for the same story are treated as duplicates. */
export const DUPLICATE_TITLE_SIMILARITY = 0.8;

const EVIDENCE_RANK: Record<EvidenceLevel, number> = {
  official: 4,
  strong: 3,
  moderate: 2,
  weak: 1,
  conflicting: 0,
};

const CONFIRMATION_RANK: Record<ConfirmationStatus, number> = {
  rumor: 0,
  disputed: 0,
  attributed_report: 1,
  reported: 2,
  confirmed: 3,
  official: 4,
};

/**
 * Phrases that assert a completed or confirmed transfer.
 * They are only permitted when the evidence and transfer stage support `official`/`confirmed`.
 */
const CONFIRMED_TRANSFER_PHRASES = [
  "has signed",
  "have signed",
  "has joined",
  "have joined",
  "has completed a move",
  "completed the signing",
  "deal is done",
  "officially signed",
  "officially joined",
  "confirmed the signing",
  "confirmed the transfer",
  "is now a",
  "transfer is complete",
  "move is complete",
];

/** Hedging that keeps a claim attributed rather than asserted. */
const ATTRIBUTION_MARKERS = [
  "according to",
  "reported",
  "reports",
  "claim",
  "claims",
  "understood",
  "believed",
  "linked",
  "rumour",
  "rumor",
  "speculation",
];

function finding(
  code: ValidationFinding["code"],
  severity: ValidationFinding["severity"],
  message: string,
  quote?: string | null,
): ValidationFinding {
  return { code, severity, message, quote: quote ?? null };
}

function wordsOf(text: string): string[] {
  return normalizeAlias(text).split(" ").filter(Boolean);
}

function titleSimilarity(a: string, b: string): number {
  const setA = new Set(wordsOf(a));
  const setB = new Set(wordsOf(b));
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const word of setA) {
    if (setB.has(word)) {
      shared += 1;
    }
  }
  return shared / Math.min(setA.size, setB.size);
}

/** Returns the longest run of consecutive words the body shares with an excerpt. */
export function longestVerbatimRun(body: string, excerpt: string): string[] {
  const bodyWords = wordsOf(body);
  const excerptWords = wordsOf(excerpt);
  if (bodyWords.length === 0 || excerptWords.length === 0) {
    return [];
  }

  const bodyIndex = new Map<string, number[]>();
  for (const [index, word] of bodyWords.entries()) {
    const positions = bodyIndex.get(word) ?? [];
    positions.push(index);
    bodyIndex.set(word, positions);
  }

  let best: string[] = [];
  for (let start = 0; start < excerptWords.length; start += 1) {
    const firstWord = excerptWords[start] as string;
    for (const bodyStart of bodyIndex.get(firstWord) ?? []) {
      let length = 0;
      while (
        start + length < excerptWords.length &&
        bodyStart + length < bodyWords.length &&
        excerptWords[start + length] === bodyWords[bodyStart + length]
      ) {
        length += 1;
      }
      if (length > best.length) {
        best = excerptWords.slice(start, start + length);
      }
    }
  }
  return best;
}

function checkLengths(draft: ReportDraft): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const title = draft.title.trim();
  const summary = draft.summary.trim();
  const body = draft.body.trim();

  if (title.length < TITLE_MIN_LENGTH || title.length > TITLE_MAX_LENGTH) {
    findings.push(
      finding(
        "TITLE_LENGTH",
        "error",
        `Headline must be ${TITLE_MIN_LENGTH}-${TITLE_MAX_LENGTH} characters (got ${title.length}).`,
      ),
    );
  }
  if (summary.length < SUMMARY_MIN_LENGTH || summary.length > SUMMARY_MAX_LENGTH) {
    findings.push(
      finding(
        "SUMMARY_LENGTH",
        "error",
        `Summary must be ${SUMMARY_MIN_LENGTH}-${SUMMARY_MAX_LENGTH} characters (got ${summary.length}).`,
      ),
    );
  }
  if (body.length < BODY_MIN_LENGTH || body.length > BODY_MAX_LENGTH) {
    findings.push(
      finding(
        "BODY_LENGTH",
        "error",
        `Body must be ${BODY_MIN_LENGTH}-${BODY_MAX_LENGTH} characters (got ${body.length}).`,
      ),
    );
  }
  return findings;
}

function checkRequiredFields(draft: ReportDraft): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const required: Array<[string, unknown]> = [
    ["title", draft.title],
    ["summary", draft.summary],
    ["body", draft.body],
    ["category", draft.category],
    ["reportType", draft.reportType],
    ["confirmationStatus", draft.confirmationStatus],
  ];

  for (const [name, value] of required) {
    if (typeof value !== "string" || value.trim().length === 0) {
      findings.push(finding("MISSING_FIELD", "error", `Required field "${name}" is missing.`));
    }
  }
  if (draft.claims.length === 0) {
    findings.push(
      finding("MISSING_FIELD", "error", "Report must cite at least one evidence-backed claim."),
    );
  }
  return findings;
}

function checkEvidenceReferences(
  draft: ReportDraft,
  context: ReportValidationContext,
): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const knownEvidenceIds = new Set(context.evidence.map((record) => record.evidenceId));

  if (context.evidence.length === 0) {
    findings.push(finding("NO_SOURCE_REFERENCES", "error", "The story has no evidence to cite."));
    return findings;
  }

  const citedEvidenceIds = new Set<string>();
  for (const claim of draft.claims) {
    if (claim.evidenceIds.length === 0) {
      findings.push(
        finding("UNSUPPORTED_CLAIM", "error", "A claim cites no evidence.", claim.text),
      );
      continue;
    }
    for (const evidenceId of claim.evidenceIds) {
      if (knownEvidenceIds.has(evidenceId)) {
        citedEvidenceIds.add(evidenceId);
      } else {
        findings.push(
          finding(
            "UNKNOWN_EVIDENCE_REFERENCE",
            "error",
            `Claim cites evidence "${evidenceId}", which does not exist for this story.`,
            claim.text,
          ),
        );
      }
    }
  }

  if (citedEvidenceIds.size === 0) {
    findings.push(
      finding(
        "NO_SOURCE_REFERENCES",
        "error",
        "No valid source reference survives validation (FR-PUBLISH-011).",
      ),
    );
  }

  return findings;
}

function checkConfirmationConsistency(
  draft: ReportDraft,
  ceiling: ConfirmationStatus,
): ValidationFinding[] {
  const findings: ValidationFinding[] = [];

  if (CONFIRMATION_RANK[draft.confirmationStatus] > CONFIRMATION_RANK[ceiling]) {
    findings.push(
      finding(
        "CONFIRMATION_OVERSTATED",
        "error",
        `Confirmation status "${draft.confirmationStatus}" exceeds what the evidence and transfer stage support ("${ceiling}").`,
      ),
    );
  }

  for (const claim of draft.claims) {
    const claimStatus = (claim as { status?: ConfirmationStatus }).status;
    if (claimStatus && CONFIRMATION_RANK[claimStatus] > CONFIRMATION_RANK[ceiling]) {
      findings.push(
        finding(
          "CONFIRMATION_OVERSTATED",
          "error",
          `Claim status "${claimStatus}" exceeds the supported ceiling "${ceiling}".`,
          claim.text,
        ),
      );
    }
  }

  return findings;
}

/** BR-002: a rumour or ongoing negotiation may never be worded as a completed transfer. */
function checkRumorWording(draft: ReportDraft, ceiling: ConfirmationStatus): ValidationFinding[] {
  if (CONFIRMATION_RANK[ceiling] >= CONFIRMATION_RANK.confirmed) {
    return [];
  }

  const findings: ValidationFinding[] = [];
  const haystack = ` ${normalizeAlias(`${draft.title} ${draft.summary} ${draft.body}`)} `;
  const titleHaystack = ` ${normalizeAlias(draft.title)} `;

  for (const phrase of CONFIRMED_TRANSFER_PHRASES) {
    const normalizedPhrase = ` ${normalizeAlias(phrase)} `;
    if (!haystack.includes(normalizedPhrase)) {
      continue;
    }

    // A hedged mention in the body is acceptable; an unhedged headline never is.
    const inTitle = titleHaystack.includes(normalizedPhrase);
    const hedged =
      !inTitle &&
      ATTRIBUTION_MARKERS.some((marker) => haystack.includes(` ${normalizeAlias(marker)}`));

    if (!hedged) {
      findings.push(
        finding(
          "RUMOR_WORDED_AS_CONFIRMED",
          "error",
          `Report wording asserts a completed transfer ("${phrase}") but the evidence only supports "${ceiling}".`,
          phrase,
        ),
      );
    }
  }

  return findings;
}

/** FR-AI-010: generated reports must be original, not reproductions of source excerpts. */
function checkOriginality(
  draft: ReportDraft,
  context: ReportValidationContext,
): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  for (const record of context.evidence) {
    const run = longestVerbatimRun(draft.body, record.permittedExcerpt);
    if (run.length >= MAX_VERBATIM_RUN_WORDS) {
      findings.push(
        finding(
          "COPIED_SOURCE_TEXT",
          "error",
          `Body reproduces ${run.length} consecutive words from ${record.sourceName}'s excerpt.`,
          run.join(" "),
        ),
      );
    }
  }
  return findings;
}

/**
 * NFR-SEC-009: generated text is plain text. A model that emits markup, a script tag, an
 * embedded URL scheme or a markdown link is producing something the renderer never asked
 * for, so the draft is refused rather than stripped — silently editing model output would
 * hide the fact that it went off-format.
 */
const MARKUP_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /<[a-z/!][^>]*>/i, label: "an HTML tag" },
  { pattern: /&(?:#x?[\da-f]+|[a-z]+);/i, label: "an HTML entity" },
  { pattern: /\b(?:javascript|data|vbscript):/i, label: "a script or data URL" },
  { pattern: /\[[^\]]+]\([^)]+\)/, label: "a markdown link" },
];

function checkMarkup(draft: ReportDraft): ValidationFinding[] {
  const findings: ValidationFinding[] = [];

  for (const [field, value] of [
    ["title", draft.title],
    ["summary", draft.summary],
    ["body", draft.body],
  ] as const) {
    for (const { pattern, label } of MARKUP_PATTERNS) {
      const match = pattern.exec(value ?? "");
      if (match) {
        findings.push(
          finding(
            "UNSAFE_MARKUP",
            "error",
            `The ${field} contains ${label}; generated text must be plain text.`,
            match[0],
          ),
        );
        break;
      }
    }
  }

  return findings;
}

function checkDuplicates(
  draft: ReportDraft,
  context: ReportValidationContext,
): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const draftSlug = draft.slug ? toSlug(draft.slug) : toSlug(draft.title);

  for (const existing of context.existingReports) {
    if (existing.status === "REJECTED" || existing.status === "RETRACTED") {
      continue;
    }
    if (toSlug(existing.slug) === draftSlug) {
      findings.push(
        finding(
          "DUPLICATE_REPORT",
          "error",
          `Report slug "${draftSlug}" is already used by report ${existing.id}.`,
        ),
      );
      continue;
    }
    if (titleSimilarity(existing.title, draft.title) >= DUPLICATE_TITLE_SIMILARITY) {
      findings.push(
        finding(
          "DUPLICATE_REPORT",
          "error",
          `Report duplicates existing report ${existing.id} ("${existing.title}").`,
        ),
      );
    }
  }

  return findings;
}

function checkPolicy(context: ReportValidationContext): ValidationFinding[] {
  const findings: ValidationFinding[] = [];
  const policy = context.policy;

  if (context.storyStatus === "REJECTED" || context.storyStatus === "ARCHIVED") {
    findings.push(
      finding("STORY_BLOCKED", "error", `Story is ${context.storyStatus} and cannot be reported.`),
    );
  }

  if (!policy) {
    findings.push(
      finding(
        "POLICY_MANUAL_REVIEW",
        "warning",
        `No editorial policy is configured for category "${context.storyCategory}"; manual review is required.`,
      ),
    );
    return findings;
  }

  if (policy.globalKillSwitch) {
    findings.push(
      finding("POLICY_KILL_SWITCH", "warning", "The global auto-publish kill switch is engaged."),
    );
  }
  if (!policy.isActive || !policy.automaticPublishEnabled) {
    findings.push(
      finding(
        "POLICY_AUTO_PUBLISH_DISABLED",
        "warning",
        `Automatic publishing is disabled for category "${policy.category}".`,
      ),
    );
  }
  if (policy.requiresManualReview) {
    findings.push(
      finding(
        "POLICY_MANUAL_REVIEW",
        "warning",
        `Category "${policy.category}" requires manual editorial review.`,
      ),
    );
  }
  if (EVIDENCE_RANK[context.verificationLevel] < EVIDENCE_RANK[policy.minimumEvidenceLevel]) {
    findings.push(
      finding(
        "POLICY_EVIDENCE_THRESHOLD",
        "warning",
        `Evidence level "${context.verificationLevel}" is below the configured minimum "${policy.minimumEvidenceLevel}".`,
      ),
    );
  }
  // Well-evidenced but minor: true, checkable, and still not worth the front page unattended.
  if (context.storyImportanceScore < policy.minimumImportanceScore) {
    findings.push(
      finding(
        "POLICY_IMPORTANCE_THRESHOLD",
        "warning",
        `Importance ${context.storyImportanceScore.toFixed(2)} is below the configured minimum ${policy.minimumImportanceScore.toFixed(2)} for category "${policy.category}".`,
      ),
    );
  }
  // The circuit breaker. A feed that floods, or a grouping bug that splits one event into many
  // stories, must not be able to take the whole front page before anyone notices.
  if (
    policy.maxPublishesPerHour !== null &&
    context.recentAutoPublishCount >= policy.maxPublishesPerHour
  ) {
    findings.push(
      finding(
        "POLICY_RATE_LIMIT",
        "warning",
        `Category "${policy.category}" has already published ${context.recentAutoPublishCount} article(s) automatically in the past hour, at its ceiling of ${policy.maxPublishesPerHour}.`,
      ),
    );
  }

  return findings;
}

/**
 * Runs every editorial rule against a draft. Pure: all database state arrives in `context`.
 * Error-severity findings block publication; a subset of them also block manual approval.
 */
export function runReportValidationRules(
  context: ReportValidationContext,
  draft: ReportDraft,
  extraFindings: readonly ValidationFinding[] = [],
): ReportValidationResult {
  const confirmationCeiling = confirmationStatusForTransfer(
    context.transferStage,
    context.verificationLevel,
  );

  const findings: ValidationFinding[] = [
    ...checkRequiredFields(draft),
    ...checkLengths(draft),
    ...checkEvidenceReferences(draft, context),
    ...checkConfirmationConsistency(draft, confirmationCeiling),
    ...checkRumorWording(draft, confirmationCeiling),
    ...checkOriginality(draft, context),
    ...checkMarkup(draft),
    ...checkDuplicates(draft, context),
    ...checkPolicy(context),
    ...extraFindings,
  ];

  const hasError = findings.some((item) => item.severity === "error");
  const blocksApproval = findings.some(
    (item) => item.severity === "error" && NON_OVERRIDABLE_CODES.has(item.code),
  );

  return {
    valid: !hasError,
    // Warnings are policy gates: they stop automation but not a human editor.
    autoPublishEligible: findings.length === 0,
    approvable: !blocksApproval,
    findings,
    confirmationCeiling,
  };
}
