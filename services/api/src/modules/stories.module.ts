import {
  ConflictError,
  NotFoundError,
  ValidationError,
  assertStoryTransition,
  clampExcerpt,
  summarizeVerification,
  toSlug,
  utcNow,
  type EvidenceLevel,
  type StoryStatus,
} from "@football-reporter/core";
import {
  and,
  desc,
  eq,
  evidence,
  inArray,
  newsItems,
  sources,
  sql,
  stories,
  storyEntities,
  storyNewsItems,
  teams,
  type Database,
} from "@football-reporter/database";
import { recordAdminAction } from "./audit.module";

export interface StoryListFilter {
  processingStatus?: string;
  verificationStatus?: string;
  primaryCategory?: string;
  page?: number;
  pageSize?: number;
}

export async function listStories(db: Database, filter: StoryListFilter) {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [];
  if (filter.processingStatus) {
    conditions.push(eq(stories.processingStatus, filter.processingStatus));
  }
  if (filter.verificationStatus) {
    conditions.push(eq(stories.verificationStatus, filter.verificationStatus));
  }
  if (filter.primaryCategory) {
    conditions.push(eq(stories.primaryCategory, filter.primaryCategory));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(stories)
    .where(whereClause);

  const rows = await db
    .select({
      id: stories.id,
      title: stories.title,
      slug: stories.slug,
      primaryCategory: stories.primaryCategory,
      storyType: stories.storyType,
      transferStage: stories.transferStage,
      importanceScore: stories.importanceScore,
      verificationStatus: stories.verificationStatus,
      processingStatus: stories.processingStatus,
      firstSeenAt: stories.firstSeenAt,
      lastUpdatedAt: stories.lastUpdatedAt,
      // Columns are spelled out: a drizzle `${table.column}` inside a raw subquery renders
      // unqualified and would silently bind to the subquery's own table.
      newsItemCount: sql<number>`(
        SELECT count(*)::int FROM story_news_items WHERE story_news_items.story_id = stories.id
      )`,
      evidenceCount: sql<number>`(
        SELECT count(*)::int FROM evidence WHERE evidence.story_id = stories.id
      )`,
    })
    .from(stories)
    .where(whereClause)
    .orderBy(desc(stories.lastUpdatedAt))
    .limit(pageSize)
    .offset(offset);

  return { stories: rows, pagination: { page, pageSize, total: countRow?.total ?? 0 } };
}

/** Full evidence inspector payload: story, linked items, evidence, entities, verification. */
export async function getStoryDetail(db: Database, storyId: string) {
  const [story] = await db.select().from(stories).where(eq(stories.id, storyId)).limit(1);
  if (!story) {
    throw new NotFoundError("Story", storyId);
  }

  const linkedItems = await db
    .select({
      id: newsItems.id,
      relationshipType: storyNewsItems.relationshipType,
      originalTitle: newsItems.originalTitle,
      originalUrl: newsItems.originalUrl,
      permittedExcerpt: newsItems.permittedExcerpt,
      author: newsItems.author,
      publishedAt: newsItems.publishedAt,
      collectedAt: newsItems.collectedAt,
      processingStatus: newsItems.processingStatus,
      sourceId: sources.id,
      sourceName: sources.name,
      sourceReliability: sources.reliabilityLevel,
    })
    .from(storyNewsItems)
    .innerJoin(newsItems, eq(storyNewsItems.newsItemId, newsItems.id))
    .innerJoin(sources, eq(newsItems.sourceId, sources.id))
    .where(eq(storyNewsItems.storyId, storyId))
    .orderBy(desc(newsItems.publishedAt));

  const evidenceRows = await db
    .select()
    .from(evidence)
    .where(eq(evidence.storyId, storyId))
    .orderBy(desc(evidence.createdAt));

  const entityRows = await db
    .select({
      entityType: storyEntities.entityType,
      entityId: storyEntities.entityId,
      teamName: teams.name,
      teamSlug: teams.slug,
      isMonitored: teams.isMonitored,
    })
    .from(storyEntities)
    .leftJoin(teams, eq(storyEntities.entityId, teams.id))
    .where(eq(storyEntities.storyId, storyId));

  const verification = summarizeVerification(
    evidenceRows.map((row) => ({
      evidenceLevel: row.evidenceLevel as EvidenceLevel,
      sourceIndependenceGroup: row.sourceIndependenceGroup,
      confidence: Number(row.confidence),
    })),
  );

  return {
    story,
    newsItems: linkedItems,
    evidence: evidenceRows,
    entities: entityRows,
    verification,
  };
}

/**
 * Merges a source story into a target story (FR-STORY-005).
 * News items, evidence, and entities move across; the source story ends in MERGED.
 */
export async function mergeStories(
  db: Database,
  adminUserId: string,
  sourceStoryId: string,
  targetStoryId: string,
) {
  if (sourceStoryId === targetStoryId) {
    throw new ValidationError("A story cannot be merged into itself");
  }

  const rows = await db
    .select()
    .from(stories)
    .where(inArray(stories.id, [sourceStoryId, targetStoryId]));

  const source = rows.find((row) => row.id === sourceStoryId);
  const target = rows.find((row) => row.id === targetStoryId);
  if (!source) {
    throw new NotFoundError("Story", sourceStoryId);
  }
  if (!target) {
    throw new NotFoundError("Story", targetStoryId);
  }
  if (source.processingStatus === "MERGED") {
    throw new ConflictError("Source story has already been merged");
  }

  const nextSourceStatus = assertStoryTransition(source.processingStatus as StoryStatus, "MERGED");
  const now = utcNow();

  await db.transaction(async (tx) => {
    const targetLinks = await tx
      .select({ newsItemId: storyNewsItems.newsItemId })
      .from(storyNewsItems)
      .where(eq(storyNewsItems.storyId, targetStoryId));
    const targetItemIds = new Set(targetLinks.map((link) => link.newsItemId));

    const sourceLinks = await tx
      .select({ id: storyNewsItems.id, newsItemId: storyNewsItems.newsItemId })
      .from(storyNewsItems)
      .where(eq(storyNewsItems.storyId, sourceStoryId));

    for (const link of sourceLinks) {
      if (targetItemIds.has(link.newsItemId)) {
        await tx.delete(storyNewsItems).where(eq(storyNewsItems.id, link.id));
      } else {
        await tx
          .update(storyNewsItems)
          .set({ storyId: targetStoryId, relationshipType: "supporting" })
          .where(eq(storyNewsItems.id, link.id));
      }
    }

    await tx
      .update(evidence)
      .set({ storyId: targetStoryId })
      .where(eq(evidence.storyId, sourceStoryId));

    const targetEntities = await tx
      .select({ entityType: storyEntities.entityType, entityId: storyEntities.entityId })
      .from(storyEntities)
      .where(eq(storyEntities.storyId, targetStoryId));
    const targetEntityKeys = new Set(
      targetEntities.map((row) => `${row.entityType}:${row.entityId}`),
    );

    const sourceEntities = await tx
      .select()
      .from(storyEntities)
      .where(eq(storyEntities.storyId, sourceStoryId));

    for (const entity of sourceEntities) {
      if (targetEntityKeys.has(`${entity.entityType}:${entity.entityId}`)) {
        await tx.delete(storyEntities).where(eq(storyEntities.id, entity.id));
      } else {
        await tx
          .update(storyEntities)
          .set({ storyId: targetStoryId })
          .where(eq(storyEntities.id, entity.id));
      }
    }

    await tx
      .update(stories)
      .set({ processingStatus: nextSourceStatus, lastUpdatedAt: now, updatedAt: now })
      .where(eq(stories.id, sourceStoryId));

    await tx
      .update(stories)
      .set({
        importanceScore: Math.max(
          Number(source.importanceScore),
          Number(target.importanceScore),
        ).toFixed(2),
        lastUpdatedAt: now,
        updatedAt: now,
      })
      .where(eq(stories.id, targetStoryId));
  });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "story.merge",
    resourceType: "story",
    resourceId: sourceStoryId,
    metadata: { targetStoryId },
  });

  return getStoryDetail(db, targetStoryId);
}

/**
 * Splits selected news items out of a story into a new story (FR-STORY-006).
 * Evidence tied to the moved items follows them; verification is recomputed for both stories.
 */
export async function splitStory(
  db: Database,
  adminUserId: string,
  storyId: string,
  newsItemIds: readonly string[],
  title?: string,
) {
  if (newsItemIds.length === 0) {
    throw new ValidationError("Select at least one news item to split out");
  }

  const [story] = await db.select().from(stories).where(eq(stories.id, storyId)).limit(1);
  if (!story) {
    throw new NotFoundError("Story", storyId);
  }

  const links = await db
    .select({ id: storyNewsItems.id, newsItemId: storyNewsItems.newsItemId })
    .from(storyNewsItems)
    .where(eq(storyNewsItems.storyId, storyId));

  const linkedIds = new Set(links.map((link) => link.newsItemId));
  const unknown = newsItemIds.filter((id) => !linkedIds.has(id));
  if (unknown.length > 0) {
    throw new ValidationError(`News items are not linked to this story: ${unknown.join(", ")}`);
  }
  if (newsItemIds.length >= links.length) {
    throw new ValidationError("Splitting out every news item would leave the story empty");
  }

  const now = utcNow();
  const [firstItem] = await db
    .select({
      originalTitle: newsItems.originalTitle,
      permittedExcerpt: newsItems.permittedExcerpt,
    })
    .from(newsItems)
    .where(eq(newsItems.id, newsItemIds[0] as string))
    .limit(1);

  const newTitle = clampExcerpt(title ?? firstItem?.originalTitle ?? story.title, 200);
  const newSlug = `${toSlug(newTitle).slice(0, 80) || "story"}-${Date.now().toString(36)}`;

  const newStoryId = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(stories)
      .values({
        title: newTitle,
        slug: newSlug,
        summary: clampExcerpt(firstItem?.permittedExcerpt ?? story.summary ?? "", 400),
        primaryCategory: story.primaryCategory,
        storyType: story.storyType,
        transferStage: story.transferStage,
        importanceScore: story.importanceScore,
        verificationStatus: "weak",
        processingStatus: "PROCESSING",
        firstSeenAt: story.firstSeenAt,
        lastUpdatedAt: now,
      })
      .returning({ id: stories.id });

    if (!created) {
      throw new Error("Failed to create split story");
    }

    await tx
      .update(storyNewsItems)
      .set({ storyId: created.id, relationshipType: "primary" })
      .where(
        and(
          eq(storyNewsItems.storyId, storyId),
          inArray(storyNewsItems.newsItemId, [...newsItemIds]),
        ),
      );

    await tx
      .update(evidence)
      .set({ storyId: created.id })
      .where(and(eq(evidence.storyId, storyId), inArray(evidence.newsItemId, [...newsItemIds])));

    await tx
      .update(stories)
      .set({ lastUpdatedAt: now, updatedAt: now })
      .where(eq(stories.id, storyId));

    return created.id;
  });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "story.split",
    resourceType: "story",
    resourceId: storyId,
    metadata: { newStoryId, newsItemIds: [...newsItemIds] },
  });

  await Promise.all([
    recomputeStoryVerification(db, storyId),
    recomputeStoryVerification(db, newStoryId),
  ]);

  return { sourceStory: await getStoryDetail(db, storyId), newStoryId };
}

/** Recomputes a story's verification status from its current evidence rows. */
export async function recomputeStoryVerification(db: Database, storyId: string) {
  const evidenceRows = await db
    .select({
      evidenceLevel: evidence.evidenceLevel,
      sourceIndependenceGroup: evidence.sourceIndependenceGroup,
      confidence: evidence.confidence,
    })
    .from(evidence)
    .where(eq(evidence.storyId, storyId));

  const verification = summarizeVerification(
    evidenceRows.map((row) => ({
      evidenceLevel: row.evidenceLevel as EvidenceLevel,
      sourceIndependenceGroup: row.sourceIndependenceGroup,
      confidence: Number(row.confidence),
    })),
  );

  await db
    .update(stories)
    .set({ verificationStatus: verification.verificationStatus, updatedAt: utcNow() })
    .where(eq(stories.id, storyId));

  return verification;
}
