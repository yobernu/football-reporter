export const AI_TASKS = [
  "classification",
  "verification",
  "reporting",
  "editorial-review",
] as const;
export type AITask = (typeof AI_TASKS)[number];

export interface AICompletionRequest {
  task: AITask;
  promptVersion: string;
  /** Trusted system instructions. Never contains third-party article text. */
  systemPrompt: string;
  /** User message; third-party text inside it must already be delimiter-wrapped. */
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface AICompletionResult {
  text: string;
  provider: string;
  modelName: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

export interface AIProvider {
  readonly name: string;
  readonly modelName: string;
  isConfigured(): boolean;
  complete(request: AICompletionRequest): Promise<AICompletionResult>;
}

export class AIProviderError extends Error {
  readonly provider: string;
  readonly statusCode?: number;

  constructor(provider: string, message: string, statusCode?: number) {
    super(message);
    this.name = "AIProviderError";
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

export class AIOutputValidationError extends Error {
  readonly rawOutput: string;

  constructor(message: string, rawOutput: string) {
    super(message);
    this.name = "AIOutputValidationError";
    this.rawOutput = rawOutput.slice(0, 2_000);
  }
}

export class AINotConfiguredError extends Error {
  constructor(message = "No AI provider is configured") {
    super(message);
    this.name = "AINotConfiguredError";
  }
}

/**
 * Every key this provider holds is out of quota.
 *
 * Distinct from a generic provider failure because the caller's response differs: a failed call
 * is worth retrying, a spent pool is worth waiting out. The worker uses `retryAt` to park the
 * AI-dependent queues until a key's quota resets instead of grinding through retries that
 * cannot succeed.
 */
export class AIQuotaExhaustedError extends AIProviderError {
  /** When the first key becomes usable again, or null when nothing is scheduled to recover. */
  readonly retryAt: Date | null;

  constructor(provider: string, message: string, retryAt: Date | null = null) {
    super(provider, message, 429);
    this.name = "AIQuotaExhaustedError";
    this.retryAt = retryAt;
  }
}
