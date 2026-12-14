import { and, desc, eq, newsItems, sources, sql, type Database } from "@football-reporter/database";

export async function listNewsItems(
  db: Database,
  filter: {
    sourceId?: string;
    processingStatus?: string;
    isDuplicate?: boolean;
    page?: number;
    pageSize?: number;
  },
) {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [];
  if (filter.sourceId) {
    conditions.push(eq(newsItems.sourceId, filter.sourceId));
  }
  if (filter.processingStatus) {
    conditions.push(eq(newsItems.processingStatus, filter.processingStatus));
  }
  if (filter.isDuplicate !== undefined) {
    conditions.push(eq(newsItems.isDuplicate, filter.isDuplicate));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(newsItems)
    .where(whereClause);

  const rows = await db
    .select({
      id: newsItems.id,
      sourceId: newsItems.sourceId,
      sourceName: sources.name,
      externalId: newsItems.externalId,
      originalUrl: newsItems.originalUrl,
      canonicalUrl: newsItems.canonicalUrl,
      originalTitle: newsItems.originalTitle,
      permittedExcerpt: newsItems.permittedExcerpt,
      author: newsItems.author,
      publishedAt: newsItems.publishedAt,
      collectedAt: newsItems.collectedAt,
      isDuplicate: newsItems.isDuplicate,
      processingStatus: newsItems.processingStatus,
    })
    .from(newsItems)
    .leftJoin(sources, eq(newsItems.sourceId, sources.id))
    .where(whereClause)
    .orderBy(desc(newsItems.collectedAt))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows,
    pagination: {
      page,
      pageSize,
      total: countRow?.total ?? 0,
    },
  };
}
