/**
 * Model prices, used to turn reported token usage into an auditable spend figure.
 *
 * These are **operator-maintained estimates**, not a billing source of truth. Providers change
 * prices without changing model names, and the authoritative number is always the provider's own
 * invoice. The table exists so the newsroom can answer "roughly what has today cost, and should
 * it stop?" without waiting for a monthly bill — a daily cap derived from a stale price is still
 * far better than no cap at all.
 *
 * Prices are USD per million tokens. Verify them at the provider's pricing page when adding a
 * model, and record the date you checked.
 *
 * A model that is missing here is priced at zero and logged, which means it never trips the daily
 * cap. That is the deliberate failure direction: an unpriced model must not silently halt the
 * newsroom, but it does show up as unpriced on the operations page.
 */
export interface ModelPrice {
  /** USD per million input tokens. */
  inputPerMillion: number;
  /** USD per million output tokens. */
  outputPerMillion: number;
  /** When these figures were last checked against the provider's published prices. */
  checkedOn: string;
}

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  // Google Gemini
  "gemini-2.0-flash": { inputPerMillion: 0.1, outputPerMillion: 0.4, checkedOn: "2026-12-24" },
  "gemini-2.0-flash-lite": {
    inputPerMillion: 0.075,
    outputPerMillion: 0.3,
    checkedOn: "2026-12-24",
  },
  "gemini-3.1-flash-lite": {
    inputPerMillion: 0.075,
    outputPerMillion: 0.3,
    checkedOn: "2026-12-24",
  },
  "gemini-2.5-flash": { inputPerMillion: 0.3, outputPerMillion: 2.5, checkedOn: "2026-12-24" },
  "gemini-2.5-pro": { inputPerMillion: 1.25, outputPerMillion: 10, checkedOn: "2026-12-24" },
  // What `gemini-flash-lite-latest`, the default, resolves to today. Taken from secondary
  // sources citing Google's pricing page rather than the page itself, so treat it as the
  // estimate this table says it is and re-check it before relying on the ceiling for a real
  // bill. `-latest` is a moving alias: when Google advances it, the model recorded in `ai_runs`
  // changes and shows up as an unpriced run on /admin until it is added here.
  "gemini-3.5-flash-lite": {
    inputPerMillion: 0.3,
    outputPerMillion: 2.5,
    checkedOn: "2026-12-26",
  },
  // OpenAI
  "gpt-4o-mini": { inputPerMillion: 0.15, outputPerMillion: 0.6, checkedOn: "2026-12-24" },
  "gpt-4o": { inputPerMillion: 2.5, outputPerMillion: 10, checkedOn: "2026-12-24" },
};

/**
 * Lets an operator correct a price without a deploy, as
 * `AI_MODEL_PRICES=gemini-3.1-flash-lite:0.075:0.3,gpt-4o:2.5:10`.
 */
export function parseModelPriceOverrides(raw: string | undefined): Record<string, ModelPrice> {
  if (!raw?.trim()) {
    return {};
  }

  const overrides: Record<string, ModelPrice> = {};
  for (const entry of raw.split(",")) {
    const [model, input, output] = entry.split(":").map((part) => part.trim());
    const inputPerMillion = Number(input);
    const outputPerMillion = Number(output);
    if (!model || !Number.isFinite(inputPerMillion) || !Number.isFinite(outputPerMillion)) {
      continue;
    }
    overrides[model] = {
      inputPerMillion,
      outputPerMillion,
      checkedOn: "operator override",
    };
  }
  return overrides;
}

export interface TokenUsage {
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
}

export interface CostEstimate {
  /** USD, or null when the model has no known price. */
  estimatedCostUsd: number | null;
  priced: boolean;
}

/** Derives the USD cost of one call from its reported token usage. */
export function estimateCost(
  modelName: string,
  usage: TokenUsage | undefined,
  priceTable: Readonly<Record<string, ModelPrice>> = {
    ...MODEL_PRICES,
    ...parseModelPriceOverrides(process.env.AI_MODEL_PRICES),
  },
): CostEstimate {
  const price = priceTable[modelName];
  if (!price) {
    return { estimatedCostUsd: null, priced: false };
  }

  // A provider that reports no usage leaves us with nothing to price. Recording zero would be a
  // lie that quietly deflates the daily total, so it stays unpriced.
  if (usage?.inputTokens === undefined && usage?.outputTokens === undefined) {
    return { estimatedCostUsd: null, priced: false };
  }

  const inputCost = ((usage?.inputTokens ?? 0) / 1_000_000) * price.inputPerMillion;
  const outputCost = ((usage?.outputTokens ?? 0) / 1_000_000) * price.outputPerMillion;
  return { estimatedCostUsd: inputCost + outputCost, priced: true };
}
