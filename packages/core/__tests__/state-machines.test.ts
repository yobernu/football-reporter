import { describe, expect, it } from "vitest";
import {
  InvalidStateTransitionError,
  assertNewsItemTransition,
  assertReportTransition,
  assertStoryTransition,
  clampExcerpt,
  normalizeAlias,
  toSlug,
} from "../src";

describe("domain state machines", () => {
  it("allows valid NewsItem transitions and blocks invalid ones", () => {
    expect(assertNewsItemTransition("COLLECTED", "NORMALIZED")).toBe("NORMALIZED");
    expect(assertNewsItemTransition("NORMALIZED", "PROCESSED")).toBe("PROCESSED");
    expect(() => assertNewsItemTransition("PROCESSED", "COLLECTED")).toThrow(
      InvalidStateTransitionError,
    );
  });

  it("allows valid Story transitions and blocks invalid ones", () => {
    expect(assertStoryTransition("NEW", "PROCESSING")).toBe("PROCESSING");
    expect(assertStoryTransition("NEEDS_REVIEW", "VERIFIED")).toBe("VERIFIED");
    expect(() => assertStoryTransition("ARCHIVED", "NEW")).toThrow(InvalidStateTransitionError);
  });

  it("enforces Report publication safety transitions", () => {
    expect(assertReportTransition("DRAFT", "VALIDATING")).toBe("VALIDATING");
    expect(assertReportTransition("VALIDATING", "NEEDS_REVIEW")).toBe("NEEDS_REVIEW");
    expect(assertReportTransition("PUBLISHED", "CORRECTED")).toBe("CORRECTED");
    expect(() => assertReportTransition("DRAFT", "PUBLISHED")).toThrow(InvalidStateTransitionError);
  });
});

describe("core utilities", () => {
  it("normalizes slugs, aliases, and permitted excerpts", () => {
    expect(toSlug("Arsenal Sign Martín Zubimendi!")).toBe("arsenal-sign-martin-zubimendi");
    expect(normalizeAlias("Man. Utd / Red Devils")).toBe("man utd red devils");
    expect(clampExcerpt("<p>Breaking &amp; <b>official</b> news</p>", 100)).toBe(
      "Breaking & official news",
    );
  });
});
