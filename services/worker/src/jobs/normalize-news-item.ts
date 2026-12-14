import { NotFoundError, assertNewsItemTransition, utcNow } from "@football-reporter/core";
import { eq, newsItems, type Database } from "@football-reporter/database";
import { canonicalizeUrl, computeNormalizedContentHash } from "@football-reporter/news-sources";

/** Normalizes a collected news item and transitions its state to NORMALIZED. */
export async function normalizeNewsItemById(db: Database, newsItemId: string) {
  const [item] = await db.select().from(newsItems).where(eq(newsItems.id, newsItemId)).limit(1);

  if (!item) {
    throw new NotFoundError("NewsItem", newsItemId);
  }

  if (item.processingStatus !== "COLLECTED") {
    return item;
  }

  const nextStatus = assertNewsItemTransition("COLLECTED", "NORMALIZED");
  const canonicalUrl = canonicalizeUrl(item.originalUrl);
  const normalizedContentHash = computeNormalizedContentHash(
    item.originalTitle,
    item.permittedExcerpt,
  );

  const [updated] = await db
    .update(newsItems)
    .set({
      canonicalUrl,
      normalizedContentHash,
      processingStatus: nextStatus,
      updatedAt: utcNow(),
    })
    .where(eq(newsItems.id, newsItemId))
    .returning();

  return updated ?? item;
}
