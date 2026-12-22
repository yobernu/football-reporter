import { normalizeAlias } from "./utils";

/**
 * Generic football nouns that appear inside club aliases ("City", "United").
 * On their own they are far too ambiguous to be treated as a reliable club mention.
 */
const AMBIGUOUS_ALIAS_TOKENS = new Set([
  "city",
  "united",
  "town",
  "county",
  "rovers",
  "wanderers",
  "athletic",
  "albion",
  "reds",
  "blues",
  "gunners",
  "club",
  "fc",
]);

export interface TeamAliasEntry {
  teamId: string;
  teamSlug?: string;
  alias: string;
  normalizedAlias: string;
}

export interface TeamAliasMatch {
  teamId: string;
  teamSlug?: string;
  matchedAliases: string[];
  occurrences: number;
  confidence: number;
}

/** Confidence for a single alias hit, before multi-alias corroboration. */
function aliasConfidence(normalizedAlias: string): number {
  const tokens = normalizedAlias.split(" ").filter(Boolean);
  if (tokens.length >= 2) {
    return 0.95;
  }
  const token = tokens[0] ?? "";
  if (AMBIGUOUS_ALIAS_TOKENS.has(token)) {
    return 0.45;
  }
  if (token.length >= 7) {
    return 0.9;
  }
  if (token.length >= 3) {
    return 0.8;
  }
  return 0.5;
}

/** Counts whole-word occurrences of `needle` inside already-normalized `haystack`. */
function countWholeWordOccurrences(haystack: string, needle: string): number {
  if (!needle) {
    return 0;
  }
  const paddedHaystack = ` ${haystack} `;
  const paddedNeedle = ` ${needle} `;
  let count = 0;
  let index = paddedHaystack.indexOf(paddedNeedle);
  while (index !== -1) {
    count += 1;
    index = paddedHaystack.indexOf(paddedNeedle, index + 1);
  }
  return count;
}

/**
 * Deterministically matches monitored-team aliases against free text.
 * Pure and AI-free: this is the trusted path for "does this item involve a monitored club?".
 */
export function matchTeamAliases(
  text: string,
  aliases: readonly TeamAliasEntry[],
): TeamAliasMatch[] {
  const haystack = normalizeAlias(text);
  if (!haystack) {
    return [];
  }

  const byTeam = new Map<string, TeamAliasMatch>();

  for (const entry of aliases) {
    const normalized = entry.normalizedAlias || normalizeAlias(entry.alias);
    const occurrences = countWholeWordOccurrences(haystack, normalized);
    if (occurrences === 0) {
      continue;
    }

    const existing = byTeam.get(entry.teamId);
    const confidence = aliasConfidence(normalized);

    if (!existing) {
      byTeam.set(entry.teamId, {
        teamId: entry.teamId,
        teamSlug: entry.teamSlug,
        matchedAliases: [entry.alias],
        occurrences,
        confidence,
      });
      continue;
    }

    existing.matchedAliases.push(entry.alias);
    existing.occurrences += occurrences;
    // Independent aliases of the same club corroborate each other.
    existing.confidence = Math.min(0.99, Math.max(existing.confidence, confidence) + 0.05);
  }

  return [...byTeam.values()].toSorted(
    (a, b) => b.confidence - a.confidence || b.occurrences - a.occurrences,
  );
}

/** Resolves AI-suggested club name strings back to known teams via the alias table. */
export function resolveClubNamesToTeams(
  clubNames: readonly string[],
  aliases: readonly TeamAliasEntry[],
): TeamAliasMatch[] {
  return matchTeamAliases(clubNames.join(" . "), aliases);
}
