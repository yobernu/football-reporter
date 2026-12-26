import { containsPhrase } from "./classification";
import type { ConfirmationStatus, EvidenceLevel, TransferStage } from "./domain";
import { normalizeAlias } from "./utils";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "its",
  "of",
  "on",
  "or",
  "that",
  "the",
  "to",
  "was",
  "were",
  "will",
  "with",
]);

/** Splits text into normalized, de-duplicated content tokens. */
export function tokenize(text: string): Set<string> {
  return new Set(
    normalizeAlias(text)
      .split(" ")
      .filter((token) => token.length > 2 && !STOP_WORDS.has(token)),
  );
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) {
      intersection += 1;
    }
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function overlapRatio(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) {
    return 0;
  }
  const setB = new Set(b);
  const shared = a.filter((value) => setB.has(value)).length;
  return shared / Math.min(a.length, b.length);
}

/** Minimum combined score required to attach a news item to an existing story. */
export const STORY_MATCH_THRESHOLD = 0.45;

/**
 * Minimum headline overlap required before entity and category agreement count for anything.
 * Without this gate two unrelated stories about the same club in the same category would merge.
 */
export const MIN_STORY_TITLE_SIMILARITY = 0.15;

/** Stories older than this never absorb new items; a fresh story is created instead. */
export const STORY_MATCH_WINDOW_HOURS = 72;

export interface StoryMatchCandidate {
  storyId: string;
  title: string;
  primaryCategory: string;
  entityIds: readonly string[];
  lastUpdatedAt: Date;
}

export interface StoryMatchSubject {
  title: string;
  primaryCategory: string;
  entityIds: readonly string[];
  publishedAt?: Date | null;
}

export interface StoryMatchScore {
  storyId: string;
  score: number;
  titleSimilarity: number;
  entityOverlap: number;
  categoryMatch: boolean;
}

/** Scores how strongly a news item belongs to an existing story (0..1). */
export function scoreStoryMatch(
  subject: StoryMatchSubject,
  candidate: StoryMatchCandidate,
  options: { windowHours?: number; now?: Date } = {},
): StoryMatchScore {
  const windowHours = options.windowHours ?? STORY_MATCH_WINDOW_HOURS;
  const reference = subject.publishedAt ?? options.now ?? new Date();
  const ageHours = Math.abs(reference.getTime() - candidate.lastUpdatedAt.getTime()) / 3_600_000;

  const titleSimilarity = jaccardSimilarity(tokenize(subject.title), tokenize(candidate.title));
  const entityOverlap = overlapRatio(subject.entityIds, candidate.entityIds);
  const categoryMatch = subject.primaryCategory === candidate.primaryCategory;

  if (ageHours > windowHours || titleSimilarity < MIN_STORY_TITLE_SIMILARITY) {
    return { storyId: candidate.storyId, score: 0, titleSimilarity, entityOverlap, categoryMatch };
  }

  const score = titleSimilarity * 0.5 + entityOverlap * 0.35 + (categoryMatch ? 0.15 : 0);

  return {
    storyId: candidate.storyId,
    score: Math.round(score * 1000) / 1000,
    titleSimilarity,
    entityOverlap,
    categoryMatch,
  };
}

/** Returns the best-scoring candidate above the match threshold, or null to create a new story. */
export function selectBestStoryMatch(
  subject: StoryMatchSubject,
  candidates: readonly StoryMatchCandidate[],
  options: { windowHours?: number; now?: Date; threshold?: number } = {},
): StoryMatchScore | null {
  const threshold = options.threshold ?? STORY_MATCH_THRESHOLD;
  let best: StoryMatchScore | null = null;

  for (const candidate of candidates) {
    const scored = scoreStoryMatch(subject, candidate, options);
    if (scored.score >= threshold && (!best || scored.score > best.score)) {
      best = scored;
    }
  }

  return best;
}

/**
 * Ordered transfer-stage keyword rules, weakest to strongest.
 * The strongest matching stage wins so "medical booked" outranks a generic "linked with".
 */
const TRANSFER_STAGE_RULES: ReadonlyArray<{ stage: TransferStage; keywords: readonly string[] }> = [
  {
    stage: "rumor",
    keywords: ["rumour", "rumor", "speculation", "could move", "linked with", "reportedly eyeing"],
  },
  {
    stage: "club_interest",
    keywords: ["interested in", "monitoring", "tracking", "keen on", "scouting", "admirer of"],
  },
  {
    stage: "negotiations",
    keywords: ["talks", "negotiations", "in discussions", "opening bid", "offer", "bid rejected"],
  },
  {
    stage: "agreement",
    keywords: [
      "agreement",
      "agreed a deal",
      "agreed personal terms",
      "fee agreed",
      "verbal agreement",
    ],
  },
  { stage: "medical", keywords: ["medical", "final steps", "set to sign", "here we go"] },
  {
    stage: "official",
    keywords: [
      "officially",
      "official announcement",
      "club confirms",
      "announce the signing",
      "announced the signing",
      "confirm the signing",
      "confirms the signing",
      "confirmed the signing",
    ],
  },
  {
    stage: "completed",
    keywords: [
      "completed the signing",
      "completed his move",
      "completed her move",
      "completed the move",
      "completed the transfer",
      "has signed",
      "deal completed",
      "registered",
    ],
  },
];

/** Deterministic transfer-stage inference used as the AI-free fallback and sanity check. */
export function inferTransferStage(text: string): TransferStage | null {
  const haystack = normalizeAlias(text);
  if (!haystack) {
    return null;
  }

  let inferred: TransferStage | null = null;
  for (const rule of TRANSFER_STAGE_RULES) {
    // Whole words, for the same reason as category inference: substring matching fired "offer"
    // on "offered" and "ban" on "urban", and a stage read too strongly changes what wording the
    // article is allowed to use (BR-002).
    if (rule.keywords.some((keyword) => containsPhrase(haystack, normalizeAlias(keyword)))) {
      inferred = rule.stage;
    }
  }
  return inferred;
}

const STAGE_MAX_CONFIRMATION: Record<TransferStage, ConfirmationStatus> = {
  rumor: "rumor",
  club_interest: "rumor",
  negotiations: "attributed_report",
  agreement: "attributed_report",
  medical: "reported",
  official: "official",
  completed: "official",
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
 * Maps a transfer stage plus evidence level onto the strongest confirmation wording allowed.
 * BR-002: rumours and speculation can never be presented as confirmed transfers.
 */
export function confirmationStatusForTransfer(
  stage: TransferStage | null | undefined,
  evidenceLevel: EvidenceLevel,
): ConfirmationStatus {
  if (evidenceLevel === "conflicting") {
    return "disputed";
  }

  const evidenceCeiling: ConfirmationStatus =
    evidenceLevel === "official"
      ? "official"
      : evidenceLevel === "strong"
        ? "reported"
        : evidenceLevel === "moderate"
          ? "attributed_report"
          : "rumor";

  if (!stage) {
    return evidenceCeiling;
  }

  const stageCeiling = STAGE_MAX_CONFIRMATION[stage];
  return CONFIRMATION_RANK[stageCeiling] <= CONFIRMATION_RANK[evidenceCeiling]
    ? stageCeiling
    : evidenceCeiling;
}
