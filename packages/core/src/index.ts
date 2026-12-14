export const APP_NAME = "AI Football Reporter";

export interface ClubSummary {
  readonly name: string;
  readonly slug: string;
  readonly shortName: string;
}

export const BIG_SIX_CLUBS: readonly ClubSummary[] = [
  { name: "Arsenal", slug: "arsenal", shortName: "ARS" },
  { name: "Chelsea", slug: "chelsea", shortName: "CHE" },
  { name: "Liverpool", slug: "liverpool", shortName: "LIV" },
  { name: "Manchester City", slug: "manchester-city", shortName: "MCI" },
  { name: "Manchester United", slug: "manchester-united", shortName: "MUN" },
  { name: "Tottenham Hotspur", slug: "tottenham-hotspur", shortName: "TOT" },
];

/** Returns the current UTC timestamp in ISO-8601 format. */
export function utcNowIso(): string {
  return new Date().toISOString();
}
