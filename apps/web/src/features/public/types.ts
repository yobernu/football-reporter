/** Response shapes served by the public API (`services/api/src/routes/public`). */

export interface ArticleSummary {
  id: string;
  title: string;
  slug: string;
  summary: string;
  primaryCategory: string;
  reportType: string;
  confirmationStatus: string;
  isCorrected: boolean;
  generatedBy: string;
  leadImageUrl: string | null;
  /** Non-null only for a publisher's photograph; the page must show it beside the image. */
  leadImageCredit: string | null;
  leadImageSourceUrl: string | null;
  publishedAt: string | null;
  storyId: string;
  storyTransferStage: string | null;
}

export interface ArticleDetail extends ArticleSummary {
  body: string;
  updatedAt: string | null;
  promptVersion: string | null;
  modelName: string | null;
}

export interface ArticleSourceLink {
  sourceName: string;
  sourceUrl: string;
  originalTitle: string;
  originalUrl: string;
  publishedAt: string | null;
  attributionText: string | null;
}

export interface ArticleCorrection {
  reason: string | null;
  correctedAt: string | null;
}

export interface ArticleTeam {
  name: string;
  slug: string;
  shortName: string;
}

export interface ArticleDetailResponse {
  article: ArticleDetail;
  sources: ArticleSourceLink[];
  corrections: ArticleCorrection[];
  teams: ArticleTeam[];
  aiDisclosure: string;
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
}

export interface ArticleListResponse {
  articles: ArticleSummary[];
  pagination: Pagination;
}

export interface ArticleSearchResponse extends ArticleListResponse {
  query: string;
}

export interface HomeResponse {
  lead: ArticleSummary | null;
  latest: ArticleSummary[];
  breaking: ArticleSummary[];
  transfers: ArticleSummary[];
  analysis: ArticleSummary[];
}

export interface CategoryCount {
  slug: string;
  name: string;
  articleCount: number;
}

export interface CategoriesResponse {
  categories: CategoryCount[];
}

export interface PublicTeam {
  id: string;
  name: string;
  slug: string;
  shortName: string;
  country: string | null;
  logoUrl: string | null;
}

export interface TeamsResponse {
  teams: PublicTeam[];
}

export interface SitemapEntry {
  slug: string;
  publishedAt: string | null;
  updatedAt: string | null;
}

export interface SitemapResponse {
  articles: SitemapEntry[];
  teams: Array<{ slug: string }>;
  categories: Array<{ slug: string }>;
}

export interface PublicFixture {
  id: string;
  competition: string;
  competitionCode: string | null;
  matchday: number | null;
  kickoffAt: string;
  status: string;
  homeTeamName: string;
  awayTeamName: string;
  /** Null when the club is not one we monitor, which is most opponents. */
  homeTeamSlug: string | null;
  awayTeamSlug: string | null;
  homeScore: number | null;
  awayScore: number | null;
  venue: string | null;
}

export interface FixturesResponse {
  upcoming: PublicFixture[];
  results: PublicFixture[];
}

export interface TeamFixtureSummary {
  next: PublicFixture | null;
  last: PublicFixture | null;
}
