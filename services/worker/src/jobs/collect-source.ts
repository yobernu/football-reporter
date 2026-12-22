import { utcNow } from "@football-reporter/core";
import {
  eq,
  newsItems,
  processingJobs,
  sourceFetchLogs,
  sources,
  type Database,
} from "@football-reporter/database";
import {
  type SourceProvider,
  normalizeFetchedItem,
  resolveSourceProvider,
} from "@football-reporter/news-sources";

export interface CollectSourceResult {
  sourceId: string;
  notModified: boolean;
  itemsFound: number;
  itemsCreated: number;
  /** Items in this batch that could not be normalized or stored; see FR-OPS-008. */
  itemsSkipped: number;
  createdNewsItemIds: string[];
}

/** Collects items from one source in isolation, recording fetch logs and deduplicating inserts. */
export async function collectSourceOnce(
  db: Database,
  providers: readonly SourceProvider[],
  sourceId: string,
  processingJobId?: string,
): Promise<CollectSourceResult> {
  const [source] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
  if (!source || !source.isActive) {
    return {
      sourceId,
      notModified: false,
      itemsFound: 0,
      itemsCreated: 0,
      itemsSkipped: 0,
      createdNewsItemIds: [],
    };
  }

  const startedAt = utcNow();
  const [logRow] = await db
    .insert(sourceFetchLogs)
    .values({
      sourceId,
      status: "RUNNING",
      startedAt,
    })
    .returning();

  if (processingJobId) {
    await db
      .update(processingJobs)
      .set({ status: "RUNNING", startedAt })
      .where(eq(processingJobs.id, processingJobId));
  }

  try {
    const provider = resolveSourceProvider(providers, source.sourceType);
    const result = await provider.fetchItems(source);
    const completedAt = utcNow();

    if (result.notModified) {
      await db
        .update(sources)
        .set({
          lastSuccessAt: completedAt,
          etag: result.etag ?? source.etag,
          lastModifiedHeader: result.lastModified ?? source.lastModifiedHeader,
          updatedAt: completedAt,
        })
        .where(eq(sources.id, sourceId));

      if (logRow) {
        await db
          .update(sourceFetchLogs)
          .set({
            status: "NOT_MODIFIED",
            completedAt,
            httpStatus: result.httpStatus ?? 304,
          })
          .where(eq(sourceFetchLogs.id, logRow.id));
      }

      if (processingJobId) {
        await db
          .update(processingJobs)
          .set({ status: "COMPLETED", completedAt })
          .where(eq(processingJobs.id, processingJobId));
      }

      return {
        sourceId,
        notModified: true,
        itemsFound: 0,
        itemsCreated: 0,
        itemsSkipped: 0,
        createdNewsItemIds: [],
      };
    }

    const createdNewsItemIds: string[] = [];
    const skippedItems: string[] = [];

    for (const rawItem of result.items) {
      // One unusable entry — a malformed link, an oversized field — must not cost the
      // operator the rest of the batch (FR-OPS-008).
      try {
        const normalized = normalizeFetchedItem(sourceId, rawItem, completedAt);
        const inserted = await db
          .insert(newsItems)
          .values({
            sourceId: normalized.sourceId,
            externalId: normalized.externalId,
            originalUrl: normalized.originalUrl,
            canonicalUrl: normalized.canonicalUrl,
            originalTitle: normalized.originalTitle,
            description: normalized.description,
            permittedExcerpt: normalized.permittedExcerpt,
            author: normalized.author,
            publishedAt: normalized.publishedAt,
            collectedAt: normalized.collectedAt,
            contentHash: normalized.contentHash,
            normalizedContentHash: normalized.normalizedContentHash,
            sourceMetadata: normalized.sourceMetadata,
            processingStatus: "COLLECTED",
          })
          .onConflictDoNothing()
          .returning({ id: newsItems.id });

        if (inserted[0]?.id) {
          createdNewsItemIds.push(inserted[0].id);
        }
      } catch (itemError) {
        const reason = itemError instanceof Error ? itemError.message : String(itemError);
        skippedItems.push(`${rawItem.originalUrl}: ${reason}`);
        console.warn(
          JSON.stringify({
            level: "warn",
            service: "worker",
            job: "source.collect",
            sourceId,
            originalUrl: rawItem.originalUrl,
            msg: `Skipped an unusable feed item: ${reason}`,
          }),
        );
      }
    }

    await db
      .update(sources)
      .set({
        lastSuccessAt: completedAt,
        etag: result.etag ?? source.etag,
        lastModifiedHeader: result.lastModified ?? source.lastModifiedHeader,
        updatedAt: completedAt,
      })
      .where(eq(sources.id, sourceId));

    if (logRow) {
      await db
        .update(sourceFetchLogs)
        .set({
          status: skippedItems.length > 0 ? "PARTIAL" : "SUCCESS",
          completedAt,
          httpStatus: result.httpStatus ?? 200,
          itemsFound: result.items.length,
          itemsCreated: createdNewsItemIds.length,
          errorMessage:
            skippedItems.length > 0
              ? `Skipped ${skippedItems.length} of ${result.items.length} items: ${skippedItems.join("; ")}`.slice(
                  0,
                  1000,
                )
              : null,
        })
        .where(eq(sourceFetchLogs.id, logRow.id));
    }

    if (processingJobId) {
      await db
        .update(processingJobs)
        .set({ status: "COMPLETED", completedAt })
        .where(eq(processingJobs.id, processingJobId));
    }

    return {
      sourceId,
      notModified: false,
      itemsFound: result.items.length,
      itemsCreated: createdNewsItemIds.length,
      itemsSkipped: skippedItems.length,
      createdNewsItemIds,
    };
  } catch (error) {
    const failedAt = utcNow();
    const message = error instanceof Error ? error.message : String(error);

    await db
      .update(sources)
      .set({ lastFailureAt: failedAt, updatedAt: failedAt })
      .where(eq(sources.id, sourceId));

    if (logRow) {
      await db
        .update(sourceFetchLogs)
        .set({
          status: "FAILED",
          completedAt: failedAt,
          errorMessage: message,
        })
        .where(eq(sourceFetchLogs.id, logRow.id));
    }

    if (processingJobId) {
      await db
        .update(processingJobs)
        .set({
          status: "FAILED",
          completedAt: failedAt,
          lastError: message,
        })
        .where(eq(processingJobs.id, processingJobId));
    }

    throw error;
  }
}
