import { describe, expect, it } from "vitest";
import {
  BIG_SIX_CLUBS,
  DEFAULT_IMPORTANCE_WEIGHTS,
  computeImportanceScore,
  confirmationStatusForTransfer,
  deriveSourceIndependenceGroup,
  inferTransferStage,
  matchTeamAliases,
  normalizeAlias,
  selectBestStoryMatch,
  summarizeVerification,
  type TeamAliasEntry,
} from "../src";

const ALIASES: TeamAliasEntry[] = BIG_SIX_CLUBS.flatMap((club) =>
  club.aliases.map((alias) => ({
    teamId: club.slug,
    teamSlug: club.slug,
    alias,
    normalizedAlias: normalizeAlias(alias),
  })),
);

describe("deterministic team alias matching", () => {
  it("matches multi-word and acronym aliases with high confidence", () => {
    const matches = matchTeamAliases(
      "Manchester United agree deal as MUFC strengthen midfield",
      ALIASES,
    );
    expect(matches[0]?.teamId).toBe("manchester-united");
    expect(matches[0]?.confidence).toBeGreaterThan(0.9);
  });

  it("keeps ambiguous single-word aliases below the acceptance threshold", () => {
    const matches = matchTeamAliases("The city council approved a new stadium", ALIASES);
    const city = matches.find((match) => match.teamId === "manchester-city");
    expect(city?.confidence).toBeLessThan(0.6);
  });

  it("does not match aliases that only appear inside longer words", () => {
    expect(matchTeamAliases("Liverpudlian supporters gathered", ALIASES)).toHaveLength(0);
  });

  it("separates two clubs mentioned in the same headline", () => {
    const matches = matchTeamAliases("Arsenal host Chelsea at the Emirates", ALIASES);
    expect(matches.map((match) => match.teamId).toSorted()).toEqual(["arsenal", "chelsea"]);
  });
});

describe("importance scoring", () => {
  const now = new Date("2026-12-22T12:00:00Z");

  it("scores an official Big Six transfer above a low-reliability rumour", () => {
    const official = computeImportanceScore({
      monitoredClubInvolved: true,
      monitoredClubCount: 2,
      highestSourceReliability: "official",
      independentSourceCount: 4,
      category: "transfers",
      transferStage: "official",
      publishedAt: new Date("2026-12-22T11:30:00Z"),
      now,
    });
    const rumour = computeImportanceScore({
      monitoredClubInvolved: false,
      highestSourceReliability: "low",
      independentSourceCount: 1,
      category: "transfers",
      transferStage: "rumor",
      publishedAt: new Date("2026-12-20T11:30:00Z"),
      now,
    });

    expect(official.score).toBeGreaterThan(rumour.score);
    expect(official.score).toBeLessThanOrEqual(100);
    expect(rumour.score).toBeGreaterThanOrEqual(0);
  });

  it("never lets the AI hint dominate the deterministic score (FR-PRIORITY-003)", () => {
    const signals = {
      monitoredClubInvolved: false,
      highestSourceReliability: "low",
      independentSourceCount: 1,
      category: "analysis",
      publishedAt: new Date("2026-12-19T12:00:00Z"),
      now,
    } as const;

    const withoutHint = computeImportanceScore(signals);
    const withMaxHint = computeImportanceScore({ ...signals, aiImportanceHint: 1 });

    expect(withMaxHint.aiHintApplied).toBe(true);
    expect(withMaxHint.score).toBeGreaterThan(withoutHint.score);
    // Blend is capped, so a maximal hint can never push a weak item to the top.
    expect(withMaxHint.score).toBeLessThan(60);
  });

  it("is configurable through weights", () => {
    const signals = {
      monitoredClubInvolved: true,
      monitoredClubCount: 1,
      highestSourceReliability: "medium",
      independentSourceCount: 1,
      category: "club-news",
      publishedAt: new Date("2026-12-22T11:00:00Z"),
      now,
    } as const;

    const base = computeImportanceScore(signals, DEFAULT_IMPORTANCE_WEIGHTS);
    const clubHeavy = computeImportanceScore(signals, {
      ...DEFAULT_IMPORTANCE_WEIGHTS,
      monitoredClub: 60,
    });

    expect(clubHeavy.score).not.toBe(base.score);
  });
});

describe("evidence independence grouping (BR-003)", () => {
  it("places syndicated rewrites of one original report in a single group", () => {
    const groups = [
      { sourceId: "outlet-a", attributedOutlet: "Sky Sports" },
      { sourceId: "outlet-b", attributedOutlet: "sky sports" },
      { sourceId: "outlet-c", attributedOutlet: "Sky  Sports" },
    ].map(deriveSourceIndependenceGroup);

    expect(new Set(groups).size).toBe(1);
  });

  it("treats first-hand reports from different sources as independent", () => {
    const a = deriveSourceIndependenceGroup({ sourceId: "outlet-a" });
    const b = deriveSourceIndependenceGroup({ sourceId: "outlet-b" });
    expect(a).not.toBe(b);
  });

  it("does not let five rewrites of one report reach strong verification", () => {
    const summary = summarizeVerification(
      Array.from({ length: 5 }, () => ({
        evidenceLevel: "strong" as const,
        sourceIndependenceGroup: "origin:sky sports",
      })),
    );

    expect(summary.independentSourceCount).toBe(1);
    expect(summary.verificationStatus).toBe("moderate");
    expect(summary.autoPublishEligible).toBe(false);
  });

  it("reaches strong verification with two genuinely independent sources", () => {
    const summary = summarizeVerification([
      { evidenceLevel: "strong", sourceIndependenceGroup: "origin:sky sports" },
      { evidenceLevel: "strong", sourceIndependenceGroup: "source:bbc" },
    ]);

    expect(summary.verificationStatus).toBe("strong");
    expect(summary.autoPublishEligible).toBe(true);
  });

  it("blocks auto-publication when sources conflict (FR-EVIDENCE-009)", () => {
    const summary = summarizeVerification([
      { evidenceLevel: "official", sourceIndependenceGroup: "official:club" },
      { evidenceLevel: "conflicting", sourceIndependenceGroup: "source:tabloid" },
    ]);

    expect(summary.verificationStatus).toBe("conflicting");
    expect(summary.autoPublishEligible).toBe(false);
  });

  it("marks an official announcement as official", () => {
    const summary = summarizeVerification([
      { evidenceLevel: "official", sourceIndependenceGroup: "official:club" },
    ]);
    expect(summary.verificationStatus).toBe("official");
    expect(summary.autoPublishEligible).toBe(true);
  });

  it("returns weak with no evidence at all", () => {
    const summary = summarizeVerification([]);
    expect(summary.verificationStatus).toBe("weak");
    expect(summary.autoPublishEligible).toBe(false);
  });
});

describe("transfer stage mapping (BR-002)", () => {
  it("infers the strongest stage present in the text", () => {
    expect(inferTransferStage("Arsenal are interested in the midfielder")).toBe("club_interest");
    expect(inferTransferStage("Chelsea in talks over a deal")).toBe("negotiations");
    expect(inferTransferStage("Player to undergo a medical on Monday")).toBe("medical");
    expect(inferTransferStage("Liverpool officially announce the signing")).toBe("official");
    expect(inferTransferStage("Liverpool have completed the signing")).toBe("completed");
    expect(inferTransferStage("Spurs win at home")).toBeNull();
  });

  it("never allows a rumour to be worded as confirmed", () => {
    expect(confirmationStatusForTransfer("rumor", "strong")).toBe("rumor");
    expect(confirmationStatusForTransfer("club_interest", "official")).toBe("rumor");
    expect(confirmationStatusForTransfer("negotiations", "official")).toBe("attributed_report");
  });

  it("caps confirmation at the evidence level even for official stages", () => {
    expect(confirmationStatusForTransfer("official", "weak")).toBe("rumor");
    expect(confirmationStatusForTransfer("official", "moderate")).toBe("attributed_report");
    expect(confirmationStatusForTransfer("official", "official")).toBe("official");
  });

  it("marks conflicting evidence as disputed", () => {
    expect(confirmationStatusForTransfer("completed", "conflicting")).toBe("disputed");
  });
});

describe("story matching", () => {
  const now = new Date("2026-12-22T12:00:00Z");

  it("groups a second outlet's version of the same event into the existing story", () => {
    const match = selectBestStoryMatch(
      {
        title: "Arsenal agree deal for Martin Zubimendi",
        primaryCategory: "transfers",
        entityIds: ["arsenal"],
        publishedAt: now,
      },
      [
        {
          storyId: "story-1",
          title: "Arsenal agree a deal to sign Martin Zubimendi",
          primaryCategory: "transfers",
          entityIds: ["arsenal"],
          lastUpdatedAt: new Date("2026-12-22T10:00:00Z"),
        },
      ],
      { now },
    );

    expect(match?.storyId).toBe("story-1");
  });

  it("does not group an unrelated story about another club", () => {
    const match = selectBestStoryMatch(
      {
        title: "Chelsea confirm new stadium plans",
        primaryCategory: "club-news",
        entityIds: ["chelsea"],
        publishedAt: now,
      },
      [
        {
          storyId: "story-1",
          title: "Arsenal agree a deal to sign Martin Zubimendi",
          primaryCategory: "transfers",
          entityIds: ["arsenal"],
          lastUpdatedAt: new Date("2026-12-22T10:00:00Z"),
        },
      ],
      { now },
    );

    expect(match).toBeNull();
  });

  it("refuses to group two unrelated events about the same club and category", () => {
    const match = selectBestStoryMatch(
      {
        title: "Arsenal open talks over Viktor Gyokeres",
        primaryCategory: "transfers",
        entityIds: ["arsenal"],
        publishedAt: now,
      },
      [
        {
          storyId: "story-1",
          title: "Arsenal agree a deal to sign Martin Zubimendi",
          primaryCategory: "transfers",
          entityIds: ["arsenal"],
          lastUpdatedAt: new Date("2026-12-22T10:00:00Z"),
        },
      ],
      { now },
    );

    expect(match).toBeNull();
  });

  it("refuses to attach items to stories outside the matching window", () => {
    const match = selectBestStoryMatch(
      {
        title: "Arsenal agree deal for Martin Zubimendi",
        primaryCategory: "transfers",
        entityIds: ["arsenal"],
        publishedAt: now,
      },
      [
        {
          storyId: "story-old",
          title: "Arsenal agree deal for Martin Zubimendi",
          primaryCategory: "transfers",
          entityIds: ["arsenal"],
          lastUpdatedAt: new Date("2026-11-01T10:00:00Z"),
        },
      ],
      { now },
    );

    expect(match).toBeNull();
  });
});

describe("source independence (BR-003)", () => {
  it("counts several feeds from one publisher as a single outlet", () => {
    // BBC's main football feed and its per-club feeds are separate `sources` rows. Without the
    // publisher key, one BBC story arriving on two of them would read as two confirmations.
    const main = deriveSourceIndependenceGroup({
      sourceId: "source-bbc-main",
      publisherKey: "bbc-sport",
    });
    const club = deriveSourceIndependenceGroup({
      sourceId: "source-bbc-arsenal",
      publisherKey: "bbc-sport",
    });

    expect(main).toBe(club);
  });

  it("keeps different publishers independent", () => {
    expect(deriveSourceIndependenceGroup({ sourceId: "a", publisherKey: "bbc-sport" })).not.toBe(
      deriveSourceIndependenceGroup({ sourceId: "b", publisherKey: "sky-sports" }),
    );
  });

  it("groups by the credited outlet before anything else", () => {
    // Two different publishers both crediting Sky are repeating one report, not two.
    const first = deriveSourceIndependenceGroup({
      sourceId: "a",
      publisherKey: "reach-plc",
      attributedOutlet: "Sky Sports",
    });
    const second = deriveSourceIndependenceGroup({
      sourceId: "b",
      publisherKey: "espn",
      attributedOutlet: "sky sports",
    });

    expect(first).toBe(second);
  });

  it("groups by byline when no outlet is credited", () => {
    // A staff reporter's copy frequently runs across several titles with no "according to".
    const first = deriveSourceIndependenceGroup({
      sourceId: "a",
      publisherKey: "reach-plc",
      author: "Alex Morgan-Smith",
    });
    const second = deriveSourceIndependenceGroup({
      sourceId: "b",
      publisherKey: "espn",
      author: "alex morgan smith",
    });

    expect(first).toBe(second);
  });

  it("does not treat a desk byline as evidence of a shared origin", () => {
    const first = deriveSourceIndependenceGroup({
      sourceId: "a",
      publisherKey: "sky-sports",
      author: "Staff Reporter",
    });
    const second = deriveSourceIndependenceGroup({
      sourceId: "b",
      publisherKey: "espn",
      author: "Staff Reporter",
    });

    expect(first).not.toBe(second);
  });

  it("falls back to the feed when a source has no publisher key", () => {
    expect(deriveSourceIndependenceGroup({ sourceId: "lone-feed" })).toBe("source:lone-feed");
  });

  it("still separates two official announcements from different publishers", () => {
    const arsenal = deriveSourceIndependenceGroup({
      sourceId: "a",
      publisherKey: "arsenal-official",
      isOfficialAnnouncement: true,
    });
    const chelsea = deriveSourceIndependenceGroup({
      sourceId: "b",
      publisherKey: "chelsea-official",
      isOfficialAnnouncement: true,
    });

    expect(arsenal).not.toBe(chelsea);
    expect(arsenal.startsWith("official:")).toBe(true);
  });
});
