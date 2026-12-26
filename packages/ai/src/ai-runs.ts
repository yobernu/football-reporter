import { utcNow } from "@football-reporter/core";
import { aiRuns, eq, type Database } from "@football-reporter/database";
import { estimateCost } from "./pricing";
import type { AICompletionRequest, AICompletionResult, AIProvider } from "./types";

const OUTPUT_REFERENCE_MAX_LENGTH = 500;

export interface AiRunContext {
  /** Stable pointer to the input row, e.g. `news_item:<uuid>`. */
  inputReference: string;
}

/**
 * Executes an AI call and records it in `ai_runs` with provider, model, and prompt version.
 * Failures are recorded before being rethrown so cost and error rates stay auditable.
 */
export async function completeWithAiRunLog(
  db: Database,
  provider: AIProvider,
  request: AICompletionRequest,
  context: AiRunContext,
): Promise<AICompletionResult> {
  const startedAt = utcNow();
  const [run] = await db
    .insert(aiRuns)
    .values({
      taskType: request.task,
      provider: provider.name,
      modelName: provider.modelName,
      promptVersion: request.promptVersion,
      inputReference: context.inputReference,
      status: "RUNNING",
      startedAt,
    })
    .returning({ id: aiRuns.id });

  try {
    const result = await provider.complete(request);
    if (run) {
      const completedAt = utcNow();
      // Cost is derived from what the provider reported, against the model actually used — which
      // is not always the one requested, since the fallback provider may have switched.
      const { estimatedCostUsd } = estimateCost(result.modelName, result.usage);

      await db
        .update(aiRuns)
        .set({
          status: "COMPLETED",
          provider: result.provider,
          modelName: result.modelName,
          outputReference: result.text.slice(0, OUTPUT_REFERENCE_MAX_LENGTH),
          inputTokens: result.usage?.inputTokens ?? null,
          outputTokens: result.usage?.outputTokens ?? null,
          estimatedCostUsd: estimatedCostUsd === null ? null : estimatedCostUsd.toFixed(6),
          latencyMs: completedAt.getTime() - startedAt.getTime(),
          completedAt,
        })
        .where(eq(aiRuns.id, run.id));
    }
    return result;
  } catch (error) {
    if (run) {
      const completedAt = utcNow();
      await db
        .update(aiRuns)
        .set({
          status: "FAILED",
          errorMessage: error instanceof Error ? error.message : String(error),
          latencyMs: completedAt.getTime() - startedAt.getTime(),
          completedAt,
        })
        .where(eq(aiRuns.id, run.id));
    }
    throw error;
  }
}
