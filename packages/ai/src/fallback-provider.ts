import { GeminiProvider } from "./gemini-provider";
import { OpenAIProvider } from "./openai-provider";
import {
  AINotConfiguredError,
  AIProviderError,
  type AICompletionRequest,
  type AICompletionResult,
  type AIProvider,
} from "./types";

/** Tries each configured provider in order; the first success wins. */
export class FallbackAIProvider implements AIProvider {
  readonly name = "fallback-chain";
  private readonly providers: readonly AIProvider[];

  constructor(providers: readonly AIProvider[]) {
    this.providers = providers;
  }

  get modelName(): string {
    return this.providers.find((provider) => provider.isConfigured())?.modelName ?? "unconfigured";
  }

  isConfigured(): boolean {
    return this.providers.some((provider) => provider.isConfigured());
  }

  async complete(request: AICompletionRequest): Promise<AICompletionResult> {
    const configured = this.providers.filter((provider) => provider.isConfigured());
    if (configured.length === 0) {
      throw new AINotConfiguredError();
    }

    const failures: string[] = [];
    for (const provider of configured) {
      try {
        return await provider.complete(request);
      } catch (error) {
        failures.push(
          `${provider.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    throw new AIProviderError(this.name, `All AI providers failed — ${failures.join(" | ")}`);
  }
}

export interface AIProviderEnv {
  AI_PRIMARY_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
}

/**
 * Builds the configured provider chain from environment variables.
 * Returns null when no provider has credentials, so callers can fall back to
 * deterministic, AI-free processing instead of failing the pipeline.
 */
export function createAIProviderFromEnv(
  env: AIProviderEnv = process.env as AIProviderEnv,
  fetchFn: typeof fetch = fetch,
): AIProvider | null {
  const gemini = new GeminiProvider({
    apiKey: env.GEMINI_API_KEY,
    modelName: env.GEMINI_MODEL,
    fetchFn,
  });
  const openai = new OpenAIProvider({
    apiKey: env.OPENAI_API_KEY,
    modelName: env.OPENAI_MODEL,
    fetchFn,
  });

  const ordered =
    (env.AI_PRIMARY_PROVIDER ?? "gemini").toLowerCase() === "openai"
      ? [openai, gemini]
      : [gemini, openai];

  const chain = new FallbackAIProvider(ordered);
  return chain.isConfigured() ? chain : null;
}
