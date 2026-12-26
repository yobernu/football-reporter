import {
  NotFoundError,
  STORY_MATCH_WINDOW_HOURS,
  type StoryMatchCandidate,
  type StoryStatus,
  assertNewsItemTransition,
  assertStoryTransition,
  clampExcerpt,
  selectBestStoryMatch,
  toSlug,
  utcNow,
} from "@football-reporter/core";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  newsItemEntities,
  newsItems,
  stories,
  storyEntities,
  storyNewsItems,
  type Database,
} from "@football-reporter/database";
import type { StoredClassification } from "./classify-news-item";

/**
 * Story states that can still absorb newly collected items.
 *
 * `REPORT_GENERATED` and `COMPLETED` are included deliberately. A story does not stop
 * developing because we published about it: the outlets that pick an event up an hour later are
 * covering the *same* story, and excluding published stories here made every one of them open a
 * parallel story, which then produced a second article about the same event — the exact
 * duplication the grouping step exists to prevent.
 *
 * `STORY_MATCH_WINDOW_HOURS` still bounds this, so an old story does not keep absorbing
 * coverage forever. The state machine already allows COMPLETED → PROCESSING.
 */
const OPEN_STORY_STATUSES = [
  "NEW",
  "PROCESSING",
  "AWAITING_EVIDENCE",
  "VERIFIED",
  "NEEDS_REVIEW",
  "REPORT_GENERATED",
  "COMPLETED",
];

export interface MatchStoryResult {
  newsItemId: string;
  storyId: string | null;
  created: boolean;
  matchScore: number | null;
  skipped: boolean;
}

function readClassification(item: {
  sourceMetadata: Record<string, unknown>;
}): StoredClassification | null {
  const stored = (item.sourceMetadata as { classification?: StoredClassification }).classification;
  return stored ?? null;
}

/** Builds a collision-resistant slug; stories.slug is uniquely constrained. */
function buildStorySlug(title: string): string {
  const base = toSlug(title).slice(0, 80) || "story";
  return `${base}-${Date.now().toString(36)}${Math.floor(Math.random() * 1_000).toString(36)}`;
}

/**
 * Groups a classified news item into an existing story or opens a new one.
 * Matching is deterministic: entity overlap, title similarity, category, and a time window.
 */
export async function matchNewsItemToStory(
  db: Database,
  newsItemId: string,
  options: { now?: Date; windowHours?: number } = {},
): Promise<MatchStoryResult> {
  const now = options.now ?? utcNow();
  const windowHours = options.windowHours ?? STORY_MATCH_WINDOW_HOURS;

  const [item] = await db.select().from(newsItems).where(eq(newsItems.id, newsItemId)).limit(1);
  if (!item) {
    throw new NotFoundError("NewsItem", newsItemId);
  }

  if (item.isDuplicate || item.processingStatus !== "CLASSIFIED") {
    const [existingLink] = await db
      .select({ storyId: storyNewsItems.storyId })
      .from(storyNewsItems)
      .where(eq(storyNewsItems.newsItemId, newsItemId))
      .limit(1);
    return {
      newsItemId,
      storyId: existingLink?.storyId ?? null,
      created: false,
      matchScore: null,
      skipped: true,
    };
  }

  const classification = readClassification(item);
  if (!classification) {
    throw new NotFoundError("NewsItem classification", newsItemId);
  }

  const itemEntityRows = await db
    .select({ entityId: newsItemEntities.entityId })
    .from(newsItemEntities)
    .where(and(eq(newsItemEntities.newsItemId, item.id), eq(newsItemEntities.entityType, "team")));
  const itemEntityIds = itemEntityRows.map((row) => row.entityId);

  const cutoff = new Date(now.getTime() - windowHours * 3_600_000);
  const candidateRows = await db
    .select({
      storyId: stories.id,
      title: stories.title,
      primaryCategory: stories.primaryCategory,
      lastUpdatedAt: stories.lastUpdatedAt,
    })
    .from(stories)
    .where(
      and(
        gte(stories.lastUpdatedAt, cutoff),
        inArray(stories.processingStatus, OPEN_STORY_STATUSES),
      ),
    )
    .orderBy(desc(stories.lastUpdatedAt))
    .limit(100);

  const candidateIds = candidateRows.map((row) => row.storyId);
  const candidateEntityRows =
    candidateIds.length > 0
      ? await db
          .select({ storyId: storyEntities.storyId, entityId: storyEntities.entityId })
          .from(storyEntities)
          .where(
            and(inArray(storyEntities.storyId, candidateIds), eq(storyEntities.entityType, "team")),
          )
      : [];

  const entityIdsByStory = new Map<string, string[]>();
  for (const row of candidateEntityRows) {
    const list = entityIdsByStory.get(row.storyId) ?? [];
    list.push(row.entityId);
    entityIdsByStory.set(row.storyId, list);
  }

  const candidates: StoryMatchCandidate[] = candidateRows.map((row) => ({
    storyId: row.storyId,
    title: row.title,
    primaryCategory: row.primaryCategory,
    entityIds: entityIdsByStory.get(row.storyId) ?? [],
    lastUpdatedAt: row.lastUpdatedAt,
  }));

  const best = selectBestStoryMatch(
    {
      title: item.originalTitle,
      primaryCategory: classification.category,
      entityIds: itemEntityIds,
      publishedAt: item.publishedAt ?? item.collectedAt,
    },
    candidates,
    { windowHours, now },
  );

  const nextItemStatus = assertNewsItemTransition("CLASSIFIED", "LINKED_TO_STORY");

  const result = await db.transaction(async (tx) => {
    let storyId: string;
    let created = false;

    if (best) {
      storyId = best.storyId;
      const [story] = await tx.select().from(stories).where(eq(stories.id, storyId)).limit(1);
      if (!story) {
        throw new NotFoundError("Story", storyId);
      }

      // A story that had already produced an article reopens: new coverage is new evidence, and
      // the evidence evaluation that follows decides whether the live article needs updating.
      const reopens =
        story.processingStatus === "NEW" ||
        story.processingStatus === "COMPLETED" ||
        story.processingStatus === "REPORT_GENERATED";
      const nextStoryStatus = reopens
        ? assertStoryTransition(story.processingStatus as StoryStatus, "PROCESSING")
        : story.processingStatus;

      await tx
        .update(stories)
        .set({
          importanceScore: Math.max(
            Number(story.importanceScore),
            classification.importanceScore,
          ).toFixed(2),
          transferStage: classification.transferStage ?? story.transferStage,
          processingStatus: nextStoryStatus,
          lastUpdatedAt: now,
          updatedAt: now,
        })
        .where(eq(stories.id, storyId));
    } else {
      const title = clampExcerpt(item.originalTitle, 200) || "Untitled story";
      const [inserted] = await tx
        .insert(stories)
        .values({
          title,
          slug: buildStorySlug(title),
          summary: clampExcerpt(item.permittedExcerpt, 400),
          primaryCategory: classification.category,
          storyType: classification.storyType,
          transferStage: classification.transferStage,
          importanceScore: classification.importanceScore.toFixed(2),
          verificationStatus: "weak",
          processingStatus: assertStoryTransition("NEW", "PROCESSING"),
          firstSeenAt: item.publishedAt ?? item.collectedAt,
          lastUpdatedAt: now,
        })
        .returning({ id: stories.id });

      if (!inserted) {
        throw new Error("Failed to create story");
      }
      storyId = inserted.id;
      created = true;
    }

    await tx
      .insert(storyNewsItems)
      .values({
        storyId,
        newsItemId: item.id,
        relationshipType: created ? "primary" : "supporting",
      })
      .onConflictDoNothing();

    if (itemEntityIds.length > 0) {
      const existingEntityRows = await tx
        .select({ entityId: storyEntities.entityId })
        .from(storyEntities)
        .where(and(eq(storyEntities.storyId, storyId), eq(storyEntities.entityType, "team")));
      const existingEntityIds = new Set(existingEntityRows.map((row) => row.entityId));
      const missing = itemEntityIds.filter((entityId) => !existingEntityIds.has(entityId));

      if (missing.length > 0) {
        await tx.insert(storyEntities).values(
          missing.map((entityId) => ({
            storyId,
            entityType: "team",
            entityId,
          })),
        );
      }
    }

    await tx
      .update(newsItems)
      .set({ processingStatus: nextItemStatus, updatedAt: now })
      .where(eq(newsItems.id, item.id));

    return { storyId, created };
  });

  return {
    newsItemId,
    storyId: result.storyId,
    created: result.created,
    matchScore: best?.score ?? null,
    skipped: false,
  };
}

export { OPEN_STORY_STATUSES };
