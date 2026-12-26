export * from "./cache-tags";
export * from "./classification";
export * from "./domain";
export * from "./entity-matching";
export * from "./env";
export * from "./errors";
export * from "./evidence";
export * from "./imagery";
export * from "./importance";
export * from "./state-machines";
export * from "./story-matching";
export * from "./utils";

export const APP_NAME = "AI Football Reporter";

export interface ClubSummary {
  readonly name: string;
  readonly slug: string;
  readonly shortName: string;
  readonly aliases: readonly string[];
}

export const BIG_SIX_CLUBS: readonly ClubSummary[] = [
  {
    name: "Arsenal",
    slug: "arsenal",
    shortName: "ARS",
    aliases: ["Arsenal", "Arsenal FC", "AFC", "The Gunners", "Gunners"],
  },
  {
    name: "Chelsea",
    slug: "chelsea",
    shortName: "CHE",
    aliases: ["Chelsea", "Chelsea FC", "CFC", "The Blues"],
  },
  {
    name: "Liverpool",
    slug: "liverpool",
    shortName: "LIV",
    aliases: ["Liverpool", "Liverpool FC", "LFC", "The Reds"],
  },
  {
    name: "Manchester City",
    slug: "manchester-city",
    shortName: "MCI",
    aliases: ["Manchester City", "Man City", "MCFC", "City"],
  },
  {
    name: "Manchester United",
    slug: "manchester-united",
    shortName: "MUN",
    aliases: ["Manchester United", "Man United", "Man Utd", "MUFC", "United", "Red Devils"],
  },
  {
    name: "Tottenham Hotspur",
    slug: "tottenham-hotspur",
    shortName: "TOT",
    aliases: ["Tottenham Hotspur", "Tottenham", "Spurs", "THFC"],
  },
];
