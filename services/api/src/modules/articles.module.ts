import { EDITORIAL_CATEGORIES, NotFoundError } from "@football-reporter/core";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lte,
  ne,
  newsItems,
  publications,
  reportRevisions,
  reportSources,
  reports,
  sources,
  sql,
  stories,
  storyEntities,
  teams,
  type Database,
} from "@football-reporter/database";

/**
 * The single predicate that decides whether an article is public.
 * Every public query goes through this, so a draft, rejected, or retracted report can never
 * leak through one endpoint that forgot a filter (FR-WEB-014).
 */
function publishedOnly() {
  return and(
    eq(reports.publicationStatus, "PUBLISHED"),
    inArray(reports.editorialStatus, ["PUBLISHED", "CORRECTED"]),
    eq(publications.status, "PUBLISHED"),
    eq(publications.platform, "website"),
    sql`${publications.publishedAt} IS NOT NULL`,
    sql`${publications.unpublishedAt} IS NULL`,
  );
}

/** Columns a public reader may see. Internal evidence notes are deliberately absent. */
const PUBLIC_ARTICLE_COLUMNS = {
  id: reports.id,
  title: reports.title,
  slug: reports.slug,
  summary: reports.summary,
  primaryCategory: reports.primaryCategory,
  reportType: reports.reportType,
  confirmationStatus: reports.confirmationStatus,
  isCorrected: sql<boolean>`${reports.editorialStatus} = 'CORRECTED'`,
  generatedBy: reports.generatedBy,
  leadImageUrl: reports.leadImageUrl,
  leadImageCredit: reports.leadImageCredit,
  leadImageSourceUrl: reports.leadImageSourceUrl,
  publishedAt: publications.publishedAt,
  storyId: reports.storyId,
  storyTransferStage: stories.transferStage,
} as const;

export interface ArticleListFilter {
  category?: string;
  teamSlug?: string;
  publishedAfter?: Date;
  publishedBefore?: Date;
  page?: number;
  pageSize?: number;
}

function paginate(filter: { page?: number; pageSize?: number }) {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filter.pageSize ?? 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export async function listPublishedArticles(db: Database, filter: ArticleListFilter = {}) {
  const { page, pageSize, offset } = paginate(filter);

  const conditions = [publishedOnly()];
  if (filter.category) {
    conditions.push(eq(reports.primaryCategory, filter.category));
  }
  if (filter.publishedAfter) {
    conditions.push(gte(publications.publishedAt, filter.publishedAfter));
  }
  if (filter.publishedBefore) {
    conditions.push(lte(publications.publishedAt, filter.publishedBefore));
  }

  if (filter.teamSlug) {
    const [team] = await db
      .select({ id: teams.id })
      .from(teams)
      .where(eq(teams.slug, filter.teamSlug))
      .limit(1);

    if (!team) {
      return { articles: [], pagination: { page, pageSize, total: 0 } };
    }

    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM story_entities
        WHERE story_entities.story_id = reports.story_id
          AND story_entities.entity_type = 'team'
          AND story_entities.entity_id = ${team.id}
      )`,
    );
  }

  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .innerJoin(stories, eq(reports.storyId, stories.id))
    .where(whereClause);

  const rows = await db
    .select(PUBLIC_ARTICLE_COLUMNS)
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .innerJoin(stories, eq(reports.storyId, stories.id))
    .where(whereClause)
    .orderBy(desc(publications.publishedAt))
    .limit(pageSize)
    .offset(offset);

  return { articles: rows, pagination: { page, pageSize, total: countRow?.total ?? 0 } };
}

/** Full article for the public page, including attributed sources (FR-WEB-007). */
export async function getPublishedArticleBySlug(db: Database, slug: string) {
  const [row] = await db
    .select({
      ...PUBLIC_ARTICLE_COLUMNS,
      body: reports.body,
      updatedAt: reports.updatedAt,
      promptVersion: reports.promptVersion,
      modelName: reports.modelName,
    })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .innerJoin(stories, eq(reports.storyId, stories.id))
    .where(and(eq(reports.slug, slug), publishedOnly()))
    .limit(1);

  if (!row) {
    throw new NotFoundError("Article", slug);
  }

  // Attribution and links only; claim text and evaluation notes stay internal.
  const articleSources = await db
    .select({
      sourceName: sources.name,
      sourceUrl: sources.baseUrl,
      originalTitle: newsItems.originalTitle,
      originalUrl: newsItems.originalUrl,
      publishedAt: newsItems.publishedAt,
      attributionText: reportSources.attributionText,
    })
    .from(reportSources)
    .innerJoin(newsItems, eq(reportSources.newsItemId, newsItems.id))
    .innerJoin(sources, eq(newsItems.sourceId, sources.id))
    .where(eq(reportSources.reportId, row.id));

  // Only corrections are disclosed; routine pre-publication edits are not public.
  const corrections = await db
    .select({
      reason: reportRevisions.revisionReason,
      correctedAt: reportRevisions.createdAt,
    })
    .from(reportRevisions)
    .where(
      and(eq(reportRevisions.reportId, row.id), eq(reportRevisions.revisionType, "correction")),
    )
    .orderBy(desc(reportRevisions.createdAt));

  const teamRows = await db
    .select({ name: teams.name, slug: teams.slug, shortName: teams.shortName })
    .from(storyEntities)
    .innerJoin(teams, eq(storyEntities.entityId, teams.id))
    .where(and(eq(storyEntities.storyId, row.storyId), eq(storyEntities.entityType, "team")));

  return {
    article: row,
    sources: articleSources,
    corrections,
    teams: teamRows,
    aiDisclosure:
      "This article was drafted with AI assistance from published source reporting and reviewed against its cited sources before publication.",
  };
}

/** Related published articles: same clubs first, then same category. */
export async function listRelatedArticles(db: Database, slug: string, limit = 5) {
  const [article] = await db
    .select({ id: reports.id, storyId: reports.storyId, category: reports.primaryCategory })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .where(and(eq(reports.slug, slug), publishedOnly()))
    .limit(1);

  if (!article) {
    throw new NotFoundError("Article", slug);
  }

  // How many clubs this candidate shares with the article being read.
  const sharedTeamCount = sql<number>`(
    SELECT count(*)::int FROM story_entities related
    WHERE related.story_id = reports.story_id
      AND related.entity_type = 'team'
      AND related.entity_id IN (
        SELECT entity_id FROM story_entities
        WHERE story_id = ${article.storyId} AND entity_type = 'team'
      )
  )`;

  const rows = await db
    .select({ ...PUBLIC_ARTICLE_COLUMNS, sharedTeams: sharedTeamCount })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .innerJoin(stories, eq(reports.storyId, stories.id))
    .where(and(publishedOnly(), ne(reports.id, article.id)))
    .orderBy(
      desc(sharedTeamCount),
      desc(sql`(${reports.primaryCategory} = ${article.category})::int`),
      desc(publications.publishedAt),
    )
    .limit(limit);

  return { articles: rows };
}

/** Full-text article search backed by the GIN index (FR-WEB-010). */
export async function searchPublishedArticles(
  db: Database,
  query: string,
  filter: { category?: string; teamSlug?: string; page?: number; pageSize?: number } = {},
) {
  const trimmed = query.trim();
  const { page, pageSize, offset } = paginate(filter);

  if (trimmed.length < 2) {
    return { query: trimmed, articles: [], pagination: { page, pageSize, total: 0 } };
  }

  const conditions = [
    publishedOnly(),
    sql`to_tsvector('english', ${reports.title} || ' ' || ${reports.summary} || ' ' || ${reports.body})
        @@ plainto_tsquery('english', ${trimmed})`,
  ];

  if (filter.category) {
    conditions.push(eq(reports.primaryCategory, filter.category));
  }
  if (filter.teamSlug) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM story_entities
        JOIN teams ON teams.id = story_entities.entity_id
        WHERE story_entities.story_id = reports.story_id
          AND story_entities.entity_type = 'team'
          AND teams.slug = ${filter.teamSlug}
      )`,
    );
  }

  const whereClause = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .where(whereClause);

  const rows = await db
    .select({
      ...PUBLIC_ARTICLE_COLUMNS,
      rank: sql<number>`ts_rank(
        to_tsvector('english', ${reports.title} || ' ' || ${reports.summary} || ' ' || ${reports.body}),
        plainto_tsquery('english', ${trimmed})
      )`,
    })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .innerJoin(stories, eq(reports.storyId, stories.id))
    .where(whereClause)
    .orderBy(
      desc(sql`ts_rank(
        to_tsvector('english', ${reports.title} || ' ' || ${reports.summary} || ' ' || ${reports.body}),
        plainto_tsquery('english', ${trimmed})
      )`),
      desc(publications.publishedAt),
    )
    .limit(pageSize)
    .offset(offset);

  return {
    query: trimmed,
    articles: rows,
    pagination: { page, pageSize, total: countRow?.total ?? 0 },
  };
}

/** Home page payload: lead story, breaking news, Big Six, transfers, analysis. */
export async function getHomePageArticles(db: Database) {
  const [latest, breaking, transfers, analysis] = await Promise.all([
    listPublishedArticles(db, { pageSize: 13 }),
    listPublishedArticles(db, { category: "breaking-news", pageSize: 5 }),
    listPublishedArticles(db, { category: "transfers", pageSize: 6 }),
    listPublishedArticles(db, { category: "analysis", pageSize: 4 }),
  ]);

  const [lead, ...rest] = latest.articles;

  return {
    lead: lead ?? null,
    latest: rest,
    breaking: breaking.articles,
    transfers: transfers.articles,
    analysis: analysis.articles,
  };
}

/** Published article counts per category, for navigation. */
export async function listCategoriesWithCounts(db: Database) {
  const rows = await db
    .select({
      category: reports.primaryCategory,
      total: sql<number>`count(*)::int`,
    })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .where(publishedOnly())
    .groupBy(reports.primaryCategory);

  const counts = new Map(rows.map((row) => [row.category, row.total]));

  return {
    categories: EDITORIAL_CATEGORIES.map((category) => ({
      ...category,
      articleCount: counts.get(category.slug) ?? 0,
    })),
  };
}

/** Slugs and timestamps for sitemap generation (FR-WEB-013). */
export async function listArticleSitemapEntries(db: Database, limit = 5_000) {
  return db
    .select({
      slug: reports.slug,
      publishedAt: publications.publishedAt,
      updatedAt: reports.updatedAt,
    })
    .from(reports)
    .innerJoin(publications, eq(publications.reportId, reports.id))
    .where(publishedOnly())
    .orderBy(desc(publications.publishedAt))
    .limit(limit);
}
