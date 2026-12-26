import { ApiKeyPool, type LeasedApiKey } from "./key-pool";
import { classifyQuotaError, isKeyRejection, type ProviderErrorBody } from "./quota-errors";
import {
  AIProviderError,
  AIQuotaExhaustedError,
  type AICompletionRequest,
  type AICompletionResult,
  type AIProvider,
} from "./types";

/**
 * A moving alias, deliberately, rather than a pinned version.
 *
 * Google retires numbered models on its own schedule and a retired one fails every call with a
 * 404 — which has already broken this newsroom twice. `*-latest` follows the current release of
 * the flash-lite tier, which is also the tier with the largest free-tier allowance, so the
 * default survives a retirement instead of needing a deploy to fix one. Pin `GEMINI_MODEL` to a
 * numbered version when you want output that cannot change under you, and then check it still
 * exists before each deploy.
 */
const DEFAULT_MODEL = "gemini-flash-lite-latest";
const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export interface GeminiProviderOptions {
  /** A single key. Convenience for tests and single-key installs; wrapped in a pool of one. */
  apiKey?: string | null;
  /** Several keys, rotated and quota-tracked. Takes precedence over `apiKey`. */
  keyPool?: ApiKeyPool;
  modelName?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface GeminiResponseBody extends ProviderErrorBody {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  /** What the alias resolved to, e.g. `gemini-3.5-flash-lite` for `gemini-flash-lite-latest`. */
  modelVersion?: string;
}

/**
 * Google GenAI (Gemini) adapter over a pool of API keys.
 *
 * On the free tier a key is a quota, not an identity: the newsroom runs for as long as its keys
 * have requests left and then stops. So every call leases a key from the pool, and a rejection
 * is reported back before the next one is tried — a 429 parks that key for its quota's reset
 * and the call moves to the next key, rather than failing the job. A call fails only when every
 * key is spent, and then it fails as `AIQuotaExhaustedError` carrying the time the first key
 * recovers, so the worker can wait rather than retry.
 *
 * Keys are never logged. Errors name the key's label and fingerprint (`gemini-2 (…aB3f)`).
 */
export class GeminiProvider implements AIProvider {
  readonly name = "gemini";
  readonly modelName: string;
  readonly keyPool: ApiKeyPool;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: GeminiProviderOptions = {}) {
    this.keyPool =
      options.keyPool ??
      new ApiKeyPool({
        provider: "gemini",
        keys: options.apiKey ? [options.apiKey] : [],
      });
    this.modelName = options.modelName ?? DEFAULT_MODEL;
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  /**
   * False once every key is spent, which is what makes the rest of the pipeline degrade
   * gracefully: classification and evidence scoring fall back to their deterministic paths and
   * report generation defers its story intact, all through the check they already make.
   */
  isConfigured(): boolean {
    return this.keyPool.hasAvailableKey();
  }

  /** True when keys are configured at all, spent or not. Separates "out of quota" from "unset". */
  hasKeys(): boolean {
    return this.keyPool.size > 0;
  }

  async complete(request: AICompletionRequest): Promise<AICompletionResult> {
    if (this.keyPool.size === 0) {
      throw new AIProviderError(this.name, "No Gemini API key is configured");
    }

    const tried = new Set<string>();
    const failures: string[] = [];

    // At most one attempt per key: a pool of three keys makes three calls in the worst case,
    // never an unbounded retry loop.
    for (let attempt = 0; attempt < this.keyPool.size; attempt += 1) {
      const lease = this.keyPool.acquire(new Date(), tried);
      if (!lease) {
        break;
      }
      tried.add(lease.keyHash);

      try {
        const result = await this.callOnce(request, lease);
        this.keyPool.reportSuccess(lease.keyHash);
        return result;
      } catch (error) {
        if (error instanceof RotateToNextKey) {
          failures.push(`${lease.label} (${lease.fingerprint}): ${error.message}`);
          continue;
        }
        // A fault that says nothing about this key's quota — a timeout, a 5xx, a dead socket.
        // The key stays in rotation; trying the next one would most likely hit the same fault.
        this.keyPool.reportTransientFailure(
          lease.keyHash,
          error instanceof Error ? error.message : String(error),
        );
        throw error instanceof AIProviderError
          ? error
          : new AIProviderError(this.name, error instanceof Error ? error.message : String(error));
      }
    }

    const retryAt = this.keyPool.nextAvailableAt();
    throw new AIQuotaExhaustedError(
      this.name,
      `All ${this.keyPool.size} Gemini key(s) are out of quota${
        retryAt ? `; next available at ${retryAt.toISOString()}` : ""
      }${failures.length > 0 ? ` — ${failures.join(" | ")}` : ""}`,
      retryAt,
    );
  }

  private async callOnce(
    request: AICompletionRequest,
    lease: LeasedApiKey,
  ): Promise<AICompletionResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchFn(
        `${this.baseUrl}/models/${this.modelName}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": lease.secret,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: request.systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: request.userPrompt }] }],
            generationConfig: {
              temperature: request.temperature ?? 0.2,
              maxOutputTokens: request.maxOutputTokens ?? 2_048,
              responseMimeType: "application/json",
            },
          }),
          signal: controller.signal,
        },
      );

      const body = (await response.json().catch(() => ({}))) as GeminiResponseBody;

      if (response.status === 429) {
        const verdict = classifyQuotaError(body, response.headers);
        this.keyPool.reportRateLimited(lease.keyHash, verdict);
        throw new RotateToNextKey(verdict.message);
      }

      if (isKeyRejection(response.status, body)) {
        const message = body.error?.message ?? `rejected with HTTP ${response.status}`;
        this.keyPool.reportInvalid(lease.keyHash, message);
        throw new RotateToNextKey(message);
      }

      if (!response.ok) {
        throw new AIProviderError(
          this.name,
          body.error?.message ?? `Gemini request failed with HTTP ${response.status}`,
          response.status,
        );
      }

      const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
      if (!text) {
        throw new AIProviderError(this.name, "Gemini returned an empty response");
      }

      return {
        text,
        provider: this.name,
        // What actually ran, not what was asked for. With a moving alias these differ, and the
        // audit trail and the price lookup both want the real one.
        modelName: body.modelVersion ?? this.modelName,
        usage: {
          inputTokens: body.usageMetadata?.promptTokenCount,
          outputTokens: body.usageMetadata?.candidatesTokenCount,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Internal signal: this key is unusable, the call should continue on the next one. */
class RotateToNextKey extends Error {}
