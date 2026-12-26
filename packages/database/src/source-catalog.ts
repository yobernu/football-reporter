/**
 * The source catalog seeded into a fresh install.
 *
 * Every endpoint here was fetched and confirmed to return a parseable feed **using the
 * collector's own declared User-Agent**, which matters: several publishers serve a bot-filter
 * page instead of XML to automated clients. We never work around such a filter by disguising
 * the collector as a browser — a publisher that declines automated access is respected, and the
 * feed is left out of this catalog (see OMITTED_SOURCES below).
 *
 * `publisherKey` groups feeds that belong to one newsroom. BBC's main football feed and its six
 * per-club feeds are seven rows but one outlet, and corroboration must count outlets, not feeds
 * (BR-003) — without the key, one BBC story echoed across two of its own feeds would look like
 * two independent confirmations.
 *
 * Re-verify before a deploy with `bun scripts/verify-sources.ts`.
 */

export interface CatalogSource {
  name: string;
  baseUrl: string;
  endpointUrl: string;
  sourceType: "rss" | "atom" | "official_feed";
  publisherKey: string;
  reliabilityLevel: "official" | "high" | "medium" | "low";
  licenseType: string;
  permittedUseNotes: string;
  supportedCategories: string[];
  collectionIntervalSeconds: number;
}

const GENERAL_CATEGORIES = [
  "breaking-news",
  "transfers",
  "club-news",
  "player-news",
  "match-reports",
  "match-previews",
  "injuries-and-suspensions",
];

const BBC_CLUB_FEEDS: ReadonlyArray<{ slug: string; club: string }> = [
  { slug: "arsenal", club: "Arsenal" },
  { slug: "chelsea", club: "Chelsea" },
  { slug: "liverpool", club: "Liverpool" },
  { slug: "manchester-city", club: "Manchester City" },
  { slug: "manchester-united", club: "Manchester United" },
  { slug: "tottenham-hotspur", club: "Tottenham Hotspur" },
];

export const SOURCE_CATALOG: readonly CatalogSource[] = [
  {
    name: "BBC Sport — Football",
    baseUrl: "https://www.bbc.co.uk/sport/football",
    endpointUrl: "https://feeds.bbci.co.uk/sport/football/rss.xml",
    sourceType: "rss",
    publisherKey: "bbc-sport",
    reliabilityLevel: "high",
    licenseType: "public_rss",
    permittedUseNotes:
      "Public RSS feed. Headline, link and the feed's own description only; the article body is never fetched.",
    supportedCategories: [...GENERAL_CATEGORIES, "international-football"],
    collectionIntervalSeconds: 600,
  },
  ...BBC_CLUB_FEEDS.map(
    ({ slug, club }): CatalogSource => ({
      name: `BBC Sport — ${club}`,
      baseUrl: `https://www.bbc.co.uk/sport/football/teams/${slug}`,
      endpointUrl: `https://feeds.bbci.co.uk/sport/football/teams/${slug}/rss.xml`,
      sourceType: "rss",
      // Same newsroom as the main BBC feed: one independence group, not seven.
      publisherKey: "bbc-sport",
      reliabilityLevel: "high",
      licenseType: "public_rss",
      permittedUseNotes:
        "Public RSS feed. Headline, link and the feed's own description only; the article body is never fetched.",
      supportedCategories: GENERAL_CATEGORIES,
      collectionIntervalSeconds: 900,
    }),
  ),
  {
    name: "Sky Sports — Football",
    baseUrl: "https://www.skysports.com/football",
    endpointUrl: "https://www.skysports.com/rss/11661",
    sourceType: "rss",
    publisherKey: "sky-sports",
    reliabilityLevel: "high",
    licenseType: "public_rss",
    permittedUseNotes: "Public RSS feed. Headline, link and feed description only.",
    supportedCategories: GENERAL_CATEGORIES,
    collectionIntervalSeconds: 600,
  },
  {
    name: "Sky Sports — Premier League & transfers",
    baseUrl: "https://www.skysports.com/premier-league",
    endpointUrl: "https://www.skysports.com/rss/11095",
    sourceType: "rss",
    publisherKey: "sky-sports",
    reliabilityLevel: "high",
    licenseType: "public_rss",
    permittedUseNotes: "Public RSS feed. Headline, link and feed description only.",
    supportedCategories: ["transfers", "breaking-news", "club-news", "player-news"],
    collectionIntervalSeconds: 900,
  },
  {
    name: "ESPN — Soccer",
    baseUrl: "https://www.espn.com/soccer",
    endpointUrl: "https://www.espn.com/espn/rss/soccer/news",
    sourceType: "rss",
    publisherKey: "espn",
    reliabilityLevel: "medium",
    licenseType: "public_rss",
    permittedUseNotes: "Public RSS feed. Headline, link and feed description only.",
    supportedCategories: [...GENERAL_CATEGORIES, "international-football"],
    collectionIntervalSeconds: 900,
  },
  {
    name: "football.london",
    baseUrl: "https://www.football.london",
    endpointUrl: "https://www.football.london/?service=rss",
    sourceType: "rss",
    // Reach plc syndicates copy across its regional titles; one key keeps them one outlet.
    publisherKey: "reach-plc",
    reliabilityLevel: "medium",
    licenseType: "public_rss",
    permittedUseNotes:
      "Public RSS feed from a Reach plc title. Regional coverage of Arsenal, Chelsea and Tottenham.",
    supportedCategories: ["transfers", "club-news", "player-news", "breaking-news"],
    collectionIntervalSeconds: 1800,
  },
];

/**
 * Feeds deliberately not seeded, recorded so nobody re-adds them without reading why.
 *
 * Note what is absent: there is **no `official` tier**. Every Big Six club, the Premier League
 * and UEFA have all retired their public RSS feeds. The transfers policy still requires
 * `official` evidence to auto-publish (BR-002), which in practice means transfer reports route
 * to human review until an official source is added — the safe failure direction, and the
 * reason the policy is written against evidence level rather than against whatever is seeded.
 */
export const OMITTED_SOURCES: ReadonlyArray<{ name: string; url: string; reason: string }> = [
  {
    name: "The Guardian — Football",
    url: "https://www.theguardian.com/football/rss",
    reason:
      "Serves a bot-filter HTML page, not XML, to a declared automated client. Available properly through the Guardian Open Platform API with a free developer key — add it as a rest_api source rather than disguising the collector.",
  },
  {
    name: "Official club feeds (all six)",
    url: "arsenal.com, chelseafc.com, liverpoolfc.com, mancity.com, manutd.com, tottenhamhotspur.com",
    reason: "No club publishes a working RSS/Atom feed any more; every documented path 404s.",
  },
  {
    name: "Premier League / UEFA / FIFA",
    url: "premierleague.com, uefa.com, fifa.com",
    reason: "No public RSS feed. Would need a licensed API.",
  },
];
