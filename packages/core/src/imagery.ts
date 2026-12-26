import type { EditorialCategorySlug, ReliabilityLevel } from "./domain";

/**
 * Lead-image selection.
 *
 * The default is our own art. A feed being publicly readable does not license the photography
 * inside it — most of it belongs to a wire agency, not to the publisher syndicating it — so a
 * publisher's image is only ever used when an operator has set `imageUseAllowed` on that source,
 * and then only with a visible credit. Everything else falls back to a club crest and then to
 * category artwork, both of which we ship ourselves.
 */

/** Ranks sources for image selection; higher wins. Mirrors the evidence reliability ordering. */
const RELIABILITY_RANK: Record<string, number> = {
  official: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function reliabilityRank(level: ReliabilityLevel | string): number {
  return RELIABILITY_RANK[level] ?? 0;
}

/** Own artwork per category, served from `apps/web/public`. */
export const CATEGORY_ARTWORK: Record<EditorialCategorySlug, string> = {
  "breaking-news": "/artwork/breaking-news.svg",
  transfers: "/artwork/transfers.svg",
  "match-reports": "/artwork/match-reports.svg",
  "match-previews": "/artwork/match-previews.svg",
  "injuries-and-suspensions": "/artwork/injuries.svg",
  "club-news": "/artwork/club-news.svg",
  "player-news": "/artwork/player-news.svg",
  analysis: "/artwork/analysis.svg",
  "international-football": "/artwork/international.svg",
  "football-business-and-governance": "/artwork/business.svg",
};

export const FALLBACK_ARTWORK = "/artwork/club-news.svg";

/**
 * Our own badge for a club slug.
 *
 * These are plain monograms in the club's colours, drawn by us. They are deliberately not the
 * clubs' crests: a crest is a registered trademark, and a newsroom reporting on a club has no
 * licence to reproduce one as decoration. If a licence is ever obtained, set `teams.logo_url`
 * for that club and it takes precedence over this path without any code change.
 */
export function teamBadgePath(slug: string): string {
  return `/badges/${slug}.svg`;
}

export interface LeadImageCandidate {
  imageUrl: string | null;
  /** Whether this source's imagery may be published. Set per source by an operator. */
  imageUseAllowed: boolean;
  reliabilityLevel: ReliabilityLevel | string;
  sourceName: string;
  /** The article the image came from, linked from the credit. */
  originalUrl: string;
}

export interface LeadImageFallback {
  category: EditorialCategorySlug | string;
  /** The story's clubs, most relevant first. The first with a crest is used. */
  teams?: ReadonlyArray<{ slug: string; logoUrl: string | null }>;
}

export interface LeadImageSelection {
  url: string;
  /** Non-null only for a publisher image; the page must render it beside the picture. */
  credit: string | null;
  sourceUrl: string | null;
  origin: "publisher" | "badge" | "artwork";
}

/**
 * Picks an article's lead image: the highest-reliability licensed publisher image, else the
 * primary club's badge, else category artwork. Never returns null, so every article has a card.
 */
export function selectLeadImage(
  candidates: readonly LeadImageCandidate[],
  fallback: LeadImageFallback,
): LeadImageSelection {
  const licensed = candidates
    .filter((candidate) => candidate.imageUseAllowed && Boolean(candidate.imageUrl))
    .toSorted((a, b) => reliabilityRank(b.reliabilityLevel) - reliabilityRank(a.reliabilityLevel));

  const best = licensed[0];
  if (best?.imageUrl) {
    return {
      url: best.imageUrl,
      credit: `Photograph: ${best.sourceName}`,
      sourceUrl: best.originalUrl,
      origin: "publisher",
    };
  }

  const [primaryTeam] = fallback.teams ?? [];
  if (primaryTeam) {
    return {
      url: primaryTeam.logoUrl ?? teamBadgePath(primaryTeam.slug),
      credit: null,
      sourceUrl: null,
      origin: "badge",
    };
  }

  return {
    url: CATEGORY_ARTWORK[fallback.category as EditorialCategorySlug] ?? FALLBACK_ARTWORK,
    credit: null,
    sourceUrl: null,
    origin: "artwork",
  };
}
