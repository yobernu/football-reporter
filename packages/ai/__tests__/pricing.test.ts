import { describe, expect, it } from "vitest";
import {
  MODEL_PRICES,
  estimateCost,
  parseModelPriceOverrides,
  readDailyCostLimit,
  startOfUtcDay,
} from "../src";

const TABLE = {
  "test-model": { inputPerMillion: 1, outputPerMillion: 10, checkedOn: "2026-12-24" },
};

describe("cost estimation", () => {
  it("prices input and output tokens separately", () => {
    const { estimatedCostUsd, priced } = estimateCost(
      "test-model",
      { inputTokens: 1_000_000, outputTokens: 500_000 },
      TABLE,
    );

    expect(priced).toBe(true);
    // 1M input at $1/M plus 0.5M output at $10/M.
    expect(estimatedCostUsd).toBeCloseTo(6, 6);
  });

  it("leaves an unknown model unpriced rather than guessing zero", () => {
    expect(estimateCost("some-future-model", { inputTokens: 1_000 }, TABLE)).toEqual({
      estimatedCostUsd: null,
      priced: false,
    });
  });

  it("leaves a call unpriced when the provider reported no usage", () => {
    // Recording $0 here would quietly deflate the daily total and weaken the cap.
    expect(estimateCost("test-model", undefined, TABLE)).toEqual({
      estimatedCostUsd: null,
      priced: false,
    });
    expect(estimateCost("test-model", {}, TABLE)).toEqual({
      estimatedCostUsd: null,
      priced: false,
    });
  });

  it("prices a call that reports only one side of its usage", () => {
    const { estimatedCostUsd } = estimateCost("test-model", { outputTokens: 1_000_000 }, TABLE);
    expect(estimatedCostUsd).toBeCloseTo(10, 6);
  });

  it("ships a price for every model the providers default to", () => {
    expect(MODEL_PRICES["gemini-3.1-flash-lite"]).toBeDefined();
    expect(MODEL_PRICES["gpt-4o-mini"]).toBeDefined();
  });
});

describe("operator price overrides", () => {
  it("parses a comma-separated override list", () => {
    expect(parseModelPriceOverrides("model-a:1:2,model-b:0.5:1.5")).toEqual({
      "model-a": { inputPerMillion: 1, outputPerMillion: 2, checkedOn: "operator override" },
      "model-b": { inputPerMillion: 0.5, outputPerMillion: 1.5, checkedOn: "operator override" },
    });
  });

  it("ignores malformed entries instead of throwing at boot", () => {
    expect(parseModelPriceOverrides("broken,model-a:1:2,model-b:notanumber:3")).toEqual({
      "model-a": { inputPerMillion: 1, outputPerMillion: 2, checkedOn: "operator override" },
    });
  });

  it("treats empty configuration as no overrides", () => {
    expect(parseModelPriceOverrides(undefined)).toEqual({});
    expect(parseModelPriceOverrides("   ")).toEqual({});
  });
});

describe("daily spend limit", () => {
  it("reads a positive limit", () => {
    expect(readDailyCostLimit("12.50")).toBe(12.5);
  });

  it("treats absent, zero and nonsense as no limit, so spending is never halted by a typo", () => {
    expect(readDailyCostLimit(undefined)).toBeNull();
    expect(readDailyCostLimit("")).toBeNull();
    expect(readDailyCostLimit("0")).toBeNull();
    expect(readDailyCostLimit("-5")).toBeNull();
    expect(readDailyCostLimit("soon")).toBeNull();
  });

  it("counts the day in UTC, matching how the rows are stored", () => {
    // Late evening in UTC+13 is still the same UTC day the rows were written under.
    expect(startOfUtcDay(new Date("2026-12-24T23:59:59.000Z")).toISOString()).toBe(
      "2026-12-24T00:00:00.000Z",
    );
    expect(startOfUtcDay(new Date("2026-12-25T00:00:01.000Z")).toISOString()).toBe(
      "2026-12-25T00:00:00.000Z",
    );
  });
});
