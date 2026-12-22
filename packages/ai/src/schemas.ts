import {
  EDITORIAL_CATEGORIES,
  evidenceLevelSchema,
  transferStageSchema,
} from "@football-reporter/core";
import { z } from "zod";
import { AIOutputValidationError } from "./types";

const categorySlugs = EDITORIAL_CATEGORIES.map((category) => category.slug) as [
  string,
  ...string[],
];

export const aiCategorySchema = z.enum(categorySlugs);

/** Task A — classification output contract. */
export const classificationResultSchema = z.object({
  category: aiCategorySchema,
  confidence: z.number().min(0).max(1).default(0.5),
  isUncertain: z.boolean().default(false),
  storyType: z.enum(["news", "transfer", "match", "analysis"]).default("news"),
  transferStage: transferStageSchema.nullable().default(null),
  importanceHint: z.number().min(0).max(1).nullable().default(null),
  entities: z
    .object({
      clubs: z.array(z.string().min(1).max(120)).max(25).default([]),
      players: z.array(z.string().min(1).max(120)).max(25).default([]),
      managers: z.array(z.string().min(1).max(120)).max(25).default([]),
      competitions: z.array(z.string().min(1).max(120)).max(25).default([]),
    })
    .default({ clubs: [], players: [], managers: [], competitions: [] }),
  attributedOutlet: z.string().max(120).nullable().default(null),
  reasoning: z.string().max(800).default(""),
});

export type ClassificationResult = z.infer<typeof classificationResultSchema>;

/** Task B — evidence analysis output contract. */
export const evidenceClaimSchema = z.object({
  newsItemId: z.string().uuid(),
  claimText: z.string().min(5).max(500),
  evidenceLevel: evidenceLevelSchema,
  confidence: z.number().min(0).max(1).default(0.5),
  attributedOutlet: z.string().max(120).nullable().default(null),
  isOfficialAnnouncement: z.boolean().default(false),
  reason: z.string().min(3).max(500),
});

export const evidenceAnalysisResultSchema = z.object({
  claims: z.array(evidenceClaimSchema).max(60).default([]),
  conflicts: z
    .array(
      z.object({
        description: z.string().min(3).max(500),
        newsItemIds: z.array(z.string().uuid()).max(20).default([]),
      }),
    )
    .max(20)
    .default([]),
  overallReason: z.string().max(800).default(""),
});

export type EvidenceAnalysisResult = z.infer<typeof evidenceAnalysisResultSchema>;
export type EvidenceClaim = z.infer<typeof evidenceClaimSchema>;

/** Extracts the JSON object from a model response that may be fenced or padded with prose. */
export function extractJsonObject(raw: string): string {
  const withoutFences = raw.replace(/```(?:json)?/gi, "").trim();
  const start = withoutFences.indexOf("{");
  const end = withoutFences.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new AIOutputValidationError("AI response contained no JSON object", raw);
  }
  return withoutFences.slice(start, end + 1);
}

/**
 * Parses and strictly validates raw model output.
 * AI output is untrusted: anything that fails the schema is rejected, never partially accepted.
 */
export function parseAiJson<TSchema extends z.ZodType>(
  raw: string,
  schema: TSchema,
): z.infer<TSchema> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(raw));
  } catch (error) {
    if (error instanceof AIOutputValidationError) {
      throw error;
    }
    throw new AIOutputValidationError(
      `AI response was not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      raw,
    );
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new AIOutputValidationError(
      `AI response failed schema validation: ${result.error.issues
        .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
        .join("; ")}`,
      raw,
    );
  }
  return result.data;
}

/**
 * Drops claims whose `newsItemId` is not part of the story.
 * Model-supplied identifiers are never trusted without a database-backed allow list.
 */
export function groundClaimsToKnownItems(
  claims: readonly EvidenceClaim[],
  allowedNewsItemIds: readonly string[],
): { grounded: EvidenceClaim[]; rejected: EvidenceClaim[] } {
  const allowed = new Set(allowedNewsItemIds);
  const grounded: EvidenceClaim[] = [];
  const rejected: EvidenceClaim[] = [];
  for (const claim of claims) {
    if (allowed.has(claim.newsItemId)) {
      grounded.push(claim);
    } else {
      rejected.push(claim);
    }
  }
  return { grounded, rejected };
}
