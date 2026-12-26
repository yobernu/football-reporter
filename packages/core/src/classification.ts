import type { EditorialCategorySlug } from "./domain";
import { normalizeAlias } from "./utils";

/**
 * Keyword rules for AI-free category inference, ordered most specific first.
 *
 * This is the path the newsroom runs on whenever no provider is configured or an AI call fails,
 * so it is not a toy fallback — on a bad provider day it classifies everything. It lives in
 * `core`, not inside the worker job, so `packages/ai/eval` can score it without a database or a
 * network, and so a change to it is measured rather than assumed.
 *
 * Matching is on whole words. Substring matching looked equivalent and was not: "ban" fired on
 * "urban", "sign" on "resignation", and a sacking described as following "a run of defeats" was
 * filed as a match report because "defeat" appeared inside it.
 */
export const KEYWORD_CATEGORY_RULES: ReadonlyArray<{
  category: EditorialCategorySlug;
  keywords: readonly string[];
}> = [
  {
    category: "analysis",
    keywords: ["analysis", "tactical", "tactics", "explained", "opinion", "column", "verdict"],
  },
  {
    category: "football-business-and-governance",
    keywords: [
      "spending rules",
      "financial rules",
      "profit and sustainability",
      "profitability and sustainability",
      "financial fair play",
      "governance",
      "league vote",
      "clubs vote",
      "vote on",
      "sanction",
      "points deduction",
      "broadcast deal",
      "ownership",
      "takeover",
      "regulator",
    ],
  },
  {
    category: "international-football",
    keywords: [
      "international squad",
      "name their squad",
      "names his squad",
      "world cup",
      "euro qualifier",
      "qualifying matches",
      "nations league",
      "international break",
      "international fixtures",
      "caps",
    ],
  },
  {
    category: "match-previews",
    keywords: [
      "preview",
      "team news ahead",
      "predicted lineup",
      "predicted line up",
      "predicted xi",
      "ahead of the weekend",
      "ahead of the derby",
    ],
  },
  {
    category: "match-reports",
    keywords: [
      "full time",
      "match report",
      "final whistle",
      "player ratings",
      "settled the match",
      "won",
      "beat",
      "thrashed",
      "held to a draw",
    ],
  },
  {
    category: "injuries-and-suspensions",
    keywords: [
      "injury",
      "injured",
      "suspended",
      "suspension",
      "banned",
      "sidelined",
      "hamstring",
      "ruled out",
      "red card",
      "dismissal",
      "out for",
    ],
  },
  {
    category: "transfers",
    keywords: [
      "transfer",
      "signing",
      "sign",
      "signs",
      "signed",
      "bid",
      "fee",
      "loan",
      "contract",
      "deal",
      "move for",
      "move to",
      "monitoring",
      "weighing up",
      "approach for",
      "swoop",
      "recall",
      "recalled",
      "personal terms",
      "release clause",
    ],
  },
];

/** The category assigned when no rule matches: most football copy is club news. */
export const DEFAULT_CATEGORY: EditorialCategorySlug = "club-news";

/**
 * True when `phrase` occurs in `haystack` on whole-word boundaries.
 * Both are expected to be normalized already (lowercase, punctuation collapsed to spaces).
 */
function containsPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) {
    return false;
  }
  const padded = ` ${haystack} `;
  return padded.includes(` ${phrase} `);
}

/** AI-free category inference used when no provider is configured or the AI call fails. */
export function inferCategoryDeterministically(text: string): EditorialCategorySlug {
  const haystack = normalizeAlias(text);
  for (const rule of KEYWORD_CATEGORY_RULES) {
    if (rule.keywords.some((keyword) => containsPhrase(haystack, normalizeAlias(keyword)))) {
      return rule.category;
    }
  }
  return DEFAULT_CATEGORY;
}

export { containsPhrase };
