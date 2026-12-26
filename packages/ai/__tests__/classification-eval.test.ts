import { inferCategoryDeterministically } from "@football-reporter/core";
import { describe, expect, it } from "vitest";
import { CLASSIFICATION_CASES, type ClassificationCase } from "../eval/fixtures";
import { ACCURACY_THRESHOLDS, evaluateDeterministic, findRegressions } from "../eval/run";

describe("classification eval harness", () => {
  it("holds the deterministic classifier above its floors", () => {
    const report = evaluateDeterministic();

    expect(report.outcomes).toHaveLength(CLASSIFICATION_CASES.length);
    // The failure message names the dimensions that slipped, so a red build says what broke.
    expect(findRegressions(report)).toEqual([]);
    expect(report.categoryAccuracy).toBeGreaterThanOrEqual(ACCURACY_THRESHOLDS.category);
  });

  it("scores every fixture on a dimension the fixture declares", () => {
    const report = evaluateDeterministic();

    for (const outcome of report.outcomes) {
      const fixture = CLASSIFICATION_CASES.find((testCase) => testCase.id === outcome.id);
      expect(fixture, `no fixture for outcome ${outcome.id}`).toBeDefined();
      expect(outcome.stageCorrect === null).toBe(fixture?.expectedTransferStage === undefined);
      expect(outcome.clubsCorrect === null).toBe(fixture?.expectedClubs === undefined);
    }
  });

  it("accepts a prediction listed in alsoAcceptable", () => {
    const base: ClassificationCase = {
      id: "also-acceptable",
      title: "Arsenal hold talks over a move for the Lyon winger",
      excerpt: "The clubs have opened negotiations over a fee for the France international.",
      expectedCategory: "club-news",
      alsoAcceptable: ["transfers"],
      note: "fixture-level check",
    };

    expect(evaluateDeterministic([base]).categoryAccuracy).toBe(1);
    expect(evaluateDeterministic([{ ...base, alsoAcceptable: undefined }]).categoryAccuracy).toBe(
      0,
    );
  });

  it("names each dimension that falls below its floor", () => {
    const failing = {
      mode: "deterministic" as const,
      outcomes: [],
      categoryAccuracy: 0.5,
      stageAccuracy: 0.1,
      clubAccuracy: 1,
    };

    const regressions = findRegressions(failing);
    expect(regressions).toHaveLength(2);
    expect(regressions[0]).toContain("category");
    expect(regressions[1]).toContain("transfer stage");
    // A dimension no fixture scored is absent, not a failure.
    expect(findRegressions({ ...failing, categoryAccuracy: 1, stageAccuracy: null })).toEqual([]);
  });

  it("reports no accuracy for a dimension no fixture declares", () => {
    const report = evaluateDeterministic([
      {
        id: "category-only",
        title: "Chelsea confirm a new shirt sponsorship deal",
        excerpt: "The agreement runs to 2030 and is the largest in the club's history.",
        expectedCategory: "football-business-and-governance",
        note: "fixture-level check",
      },
    ]);

    expect(report.stageAccuracy).toBeNull();
    expect(report.clubAccuracy).toBeNull();
  });
});

describe("deterministic category rules", () => {
  // Each of these was a real miss the harness surfaced: substring matching fired a rule on a
  // word that merely contained a keyword, and filed the story under the wrong desk.
  it.each([
    ["urban regeneration around the new stadium is unaffected by the ban debate", "ban"],
    ["the manager's resignation followed a board meeting", "sign"],
    ["a run of defeats has cost the head coach his job", "defeat"],
  ])("does not treat %s as a %s keyword match", (text, _keyword) => {
    expect(inferCategoryDeterministically(text)).not.toBe("match-reports");
  });

  it("files a managerial departure as club news, not a match report", () => {
    expect(
      inferCategoryDeterministically(
        "Tottenham part company with their head coach after a run of defeats",
      ),
    ).toBe("club-news");
  });

  it("reads hedged transfer copy as a transfer story", () => {
    expect(
      inferCategoryDeterministically(
        "Manchester City are monitoring the Sporting midfielder and weighing up an approach",
      ),
    ).toBe("transfers");
  });

  it("covers the categories the keyword rules previously had no entry for", () => {
    expect(
      inferCategoryDeterministically(
        "The Premier League has approved a change to its profitability and sustainability rules",
      ),
    ).toBe("football-business-and-governance");
    expect(
      inferCategoryDeterministically(
        "England name their squad for the World Cup qualifier against Serbia",
      ),
    ).toBe("international-football");
  });
});
