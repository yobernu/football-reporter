import type { EditorialCategorySlug } from "./domain";
import type { TransferStage } from "./domain";

/**
 * Configurable weights for the hybrid importance score (FR-PRIORITY-002, FR-PRIORITY-003).
 * Weights are points out of 100; they are intentionally data-driven so operators can retune
 * scoring without touching AI prompts.
 */
export interface ImportanceWeights {
  monitoredClub: number;
  sourceReliability: number;
  independentSources: number;
  categorySignificance: number;
  transferSignificance: number;
  competitionImportance: number;
  recency: number;
  storyDevelopment: number;
}

export const DEFAULT_IMPORTANCE_WEIGHTS: ImportanceWeights = {
  monitoredClub: 25,
  sourceReliability: 15,
  independentSources: 15,
  categorySignificance: 15,
  transferSignificance: 10,
  competitionImportance: 8,
  recency: 7,
  storyDevelopment: 5,
};

/**
 * Maximum share of the final score that an AI-suggested importance hint may contribute.
 * FR-PRIORITY-003 forbids relying solely on AI, so the hint only nudges the deterministic score.
 */
export const DEFAULT_AI_HINT_BLEND = 0.2;

const CATEGORY_SIGNIFICANCE: Record<string, number> = {
  "breaking-news": 1,
  transfers: 0.8,
  "injuries-and-suspensions": 0.7,
  "club-news": 0.6,
  "player-news": 0.6,
  "match-reports": 0.6,
  "match-previews": 0.5,
  "international-football": 0.5,
  "football-business-and-governance": 0.5,
  analysis: 0.4,
};

const TRANSFER_STAGE_SIGNIFICANCE: Record<TransferStage, number> = {
  rumor: 0.2,
  club_interest: 0.35,
  negotiations: 0.5,
  agreement: 0.7,
  medical: 0.85,
  official: 1,
  completed: 1,
};

const RELIABILITY_SIGNIFICANCE: Record<string, number> = {
  official: 1,
  high: 0.8,
  medium: 0.55,
  low: 0.3,
};

const COMPETITION_SIGNIFICANCE: Record<string, number> = {
  elite: 1,
  major: 0.75,
  domestic: 0.5,
  other: 0.25,
};

const RECENCY_FULL_SCORE_HOURS = 2;
const RECENCY_ZERO_SCORE_HOURS = 72;

export interface ImportanceSignals {
  monitoredClubInvolved: boolean;
  monitoredClubCount?: number;
  highestSourceReliability?: string | null;
  independentSourceCount?: number;
  category?: EditorialCategorySlug | string | null;
  transferStage?: TransferStage | null;
  competitionTier?: "elite" | "major" | "domestic" | "other" | null;
  publishedAt?: Date | null;
  now?: Date;
  isMajorDevelopment?: boolean;
  /** Optional AI hint in the 0..1 range; blended at a capped weight, never trusted alone. */
  aiImportanceHint?: number | null;
}

export interface ImportanceBreakdown {
  monitoredClub: number;
  sourceReliability: number;
  independentSources: number;
  categorySignificance: number;
  transferSignificance: number;
  competitionImportance: number;
  recency: number;
  storyDevelopment: number;
}

export interface ImportanceResult {
  /** Final score, 0..100, rounded to two decimals. */
  score: number;
  deterministicScore: number;
  breakdown: ImportanceBreakdown;
  aiHintApplied: boolean;
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function recencyFactor(publishedAt: Date | null | undefined, now: Date): number {
  if (!publishedAt) {
    return 0.5;
  }
  const hours = (now.getTime() - publishedAt.getTime()) / 3_600_000;
  if (hours <= RECENCY_FULL_SCORE_HOURS) {
    return 1;
  }
  if (hours >= RECENCY_ZERO_SCORE_HOURS) {
    return 0;
  }
  return clamp01(
    1 - (hours - RECENCY_FULL_SCORE_HOURS) / (RECENCY_ZERO_SCORE_HOURS - RECENCY_FULL_SCORE_HOURS),
  );
}

/**
 * Computes a deterministic, configurable importance score blended with an optional AI hint.
 * Never discards items: low scores simply deprioritize downstream processing (FR-PRIORITY-004).
 */
export function computeImportanceScore(
  signals: ImportanceSignals,
  weights: ImportanceWeights = DEFAULT_IMPORTANCE_WEIGHTS,
  aiHintBlend: number = DEFAULT_AI_HINT_BLEND,
): ImportanceResult {
  const now = signals.now ?? new Date();

  const clubFactor = signals.monitoredClubInvolved
    ? clamp01(0.8 + 0.2 * Math.max(0, (signals.monitoredClubCount ?? 1) - 1))
    : 0;
  const reliabilityFactor = RELIABILITY_SIGNIFICANCE[signals.highestSourceReliability ?? ""] ?? 0.3;
  const independentFactor = clamp01((signals.independentSourceCount ?? 1) / 4);
  const categoryFactor = CATEGORY_SIGNIFICANCE[signals.category ?? ""] ?? 0.4;
  const transferFactor = signals.transferStage
    ? TRANSFER_STAGE_SIGNIFICANCE[signals.transferStage]
    : 0;
  const competitionFactor = COMPETITION_SIGNIFICANCE[signals.competitionTier ?? ""] ?? 0.25;
  const recency = recencyFactor(signals.publishedAt, now);
  const developmentFactor = signals.isMajorDevelopment ? 1 : 0;

  const breakdown: ImportanceBreakdown = {
    monitoredClub: clubFactor * weights.monitoredClub,
    sourceReliability: reliabilityFactor * weights.sourceReliability,
    independentSources: independentFactor * weights.independentSources,
    categorySignificance: categoryFactor * weights.categorySignificance,
    transferSignificance: transferFactor * weights.transferSignificance,
    competitionImportance: competitionFactor * weights.competitionImportance,
    recency: recency * weights.recency,
    storyDevelopment: developmentFactor * weights.storyDevelopment,
  };

  const totalWeight = Object.values(weights).reduce((sum, value) => sum + value, 0) || 1;
  const rawScore = Object.values(breakdown).reduce((sum, value) => sum + value, 0);
  const deterministicScore = clamp01(rawScore / totalWeight) * 100;

  const hint = signals.aiImportanceHint;
  const useHint = typeof hint === "number" && Number.isFinite(hint);
  const blend = useHint ? Math.min(Math.max(aiHintBlend, 0), 0.5) : 0;
  const finalScore = deterministicScore * (1 - blend) + clamp01(hint ?? 0) * 100 * blend;

  return {
    score: Math.round(finalScore * 100) / 100,
    deterministicScore: Math.round(deterministicScore * 100) / 100,
    breakdown,
    aiHintApplied: useHint,
  };
}
