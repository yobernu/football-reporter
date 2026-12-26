import { GeminiProvider } from "./gemini-provider";
import { ApiKeyPool, parseApiKeyList, type ApiKeyState, type ApiKeyStateStore } from "./key-pool";
import { OpenAIProvider } from "./openai-provider";
import {
  AINotConfiguredError,
  AIProviderError,
  AIQuotaExhaustedError,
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
    // The soonest any exhausted provider recovers. Carried out of the loop so a caller that
    // waits for quota — the worker's key watcher — gets a deadline rather than a bare failure.
    let earliestRetryAt: Date | null = null;

    for (const provider of configured) {
      try {
        return await provider.complete(request);
      } catch (error) {
        if (error instanceof AIQuotaExhaustedError && error.retryAt) {
          const retryAt: Date = error.retryAt;
          earliestRetryAt =
            earliestRetryAt === null || retryAt.getTime() < earliestRetryAt.getTime()
              ? retryAt
              : earliestRetryAt;
        }
        failures.push(
          `${provider.name}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    const message = `All AI providers failed — ${failures.join(" | ")}`;
    throw earliestRetryAt
      ? new AIQuotaExhaustedError(this.name, message, earliestRetryAt)
      : new AIProviderError(this.name, message);
  }
}

export interface AIProviderEnv {
  AI_PRIMARY_PROVIDER?: string;
  /** Several comma- or whitespace-separated Gemini keys, rotated and quota-tracked. */
  GEMINI_API_KEYS?: string;
  /** A single Gemini key. Merged with `GEMINI_API_KEYS` when both are set. */
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
}

export interface CreateAIProviderOptions {
  fetchFn?: typeof fetch;
  /** Persists key quota state across restarts. Omit and the pool keeps it in memory only. */
  keyStateStore?: ApiKeyStateStore | null;
  /** Receives every key state transition, for structured logging. Never receives a key. */
  onKeyStateChange?: (state: ApiKeyState, previous: string) => void;
}

export interface AIProviderBundle {
  /** Null when no provider has credentials at all. */
  provider: AIProvider | null;
  /** The Gemini key pool, so the worker can watch quota. Null when no Gemini key is set. */
  geminiKeyPool: ApiKeyPool | null;
}

/**
 * Builds the configured provider chain, and the key pool behind it.
 *
 * Returns a null provider when nothing has credentials, so callers fall back to deterministic,
 * AI-free processing instead of failing the pipeline. The pool is returned separately because
 * the worker needs to watch quota directly — to pause the queues that cannot work without a
 * model, and to log when the newsroom's keys run dry.
 */
export function createAIProviders(
  env: AIProviderEnv = process.env as AIProviderEnv,
  options: CreateAIProviderOptions = {},
): AIProviderBundle {
  const fetchFn = options.fetchFn ?? fetch;
  const geminiKeys = parseApiKeyList(env.GEMINI_API_KEYS, env.GEMINI_API_KEY);

  const geminiKeyPool =
    geminiKeys.length > 0
      ? new ApiKeyPool({
          provider: "gemini",
          keys: geminiKeys,
          store: options.keyStateStore ?? null,
          ...(options.onKeyStateChange ? { onStateChange: options.onKeyStateChange } : {}),
        })
      : null;

  const gemini = new GeminiProvider({
    ...(geminiKeyPool ? { keyPool: geminiKeyPool } : {}),
    ...(env.GEMINI_MODEL ? { modelName: env.GEMINI_MODEL } : {}),
    fetchFn,
  });
  const openai = new OpenAIProvider({
    apiKey: env.OPENAI_API_KEY,
    ...(env.OPENAI_MODEL ? { modelName: env.OPENAI_MODEL } : {}),
    fetchFn,
  });

  const ordered =
    (env.AI_PRIMARY_PROVIDER ?? "gemini").toLowerCase() === "openai"
      ? [openai, gemini]
      : [gemini, openai];

  const chain = new FallbackAIProvider(ordered);

  // `isConfigured` is false once every key is spent, which is the right answer for callers but
  // the wrong test for "did the operator supply credentials at all". A chain built from spent
  // keys must still be returned, or a daily quota reset would never be picked up.
  const hasCredentials = geminiKeys.length > 0 || (env.OPENAI_API_KEY ?? "").trim().length > 0;

  return { provider: hasCredentials ? chain : null, geminiKeyPool };
}

/** Back-compatible shorthand for callers that only need the provider. */
export function createAIProviderFromEnv(
  env: AIProviderEnv = process.env as AIProviderEnv,
  fetchFn: typeof fetch = fetch,
): AIProvider | null {
  return createAIProviders(env, { fetchFn }).provider;
}
