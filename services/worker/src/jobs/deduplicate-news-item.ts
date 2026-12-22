import { NotFoundError, assertNewsItemTransition, utcNow } from "@football-reporter/core";
import { and, asc, eq, ne, newsItems, or, type Database } from "@football-reporter/database";

/**
 * Checks cross-source duplicate URL/content hashes.
 * Duplicates are terminal (PROCESSED); unique items stay NORMALIZED so classification can run.
 */
export async function deduplicateNewsItemById(db: Database, newsItemId: string) {
  const [item] = await db.select().from(newsItems).where(eq(newsItems.id, newsItemId)).limit(1);

  if (!item) {
    throw new NotFoundError("NewsItem", newsItemId);
  }

  if (item.processingStatus !== "NORMALIZED") {
    return item;
  }

  const [earlierMatch] = await db
    .select({ id: newsItems.id })
    .from(newsItems)
    .where(
      and(
        ne(newsItems.id, item.id),
        eq(newsItems.isDuplicate, false),
        or(
          eq(newsItems.canonicalUrl, item.canonicalUrl),
          eq(newsItems.normalizedContentHash, item.normalizedContentHash),
        ),
      ),
    )
    .orderBy(asc(newsItems.collectedAt))
    .limit(1);

  const isDuplicate = Boolean(earlierMatch);
  const nextStatus = isDuplicate
    ? assertNewsItemTransition("NORMALIZED", "PROCESSED")
    : item.processingStatus;

  const [updated] = await db
    .update(newsItems)
    .set({
      isDuplicate,
      duplicateOfNewsItemId: earlierMatch?.id ?? null,
      processingStatus: nextStatus,
      updatedAt: utcNow(),
    })
    .where(eq(newsItems.id, item.id))
    .returning();

  return updated ?? item;
}
