import { ConflictError, NotFoundError, utcNow } from "@football-reporter/core";
import {
  desc,
  eq,
  processingJobs,
  sourceFetchLogs,
  sources,
  type Database,
} from "@football-reporter/database";
import { assertSafeSourceUrl } from "@football-reporter/news-sources";
import type { SourceCollectPayload } from "@football-reporter/queue";
import { recordAdminAction } from "./audit.module";

export interface SourceCollectEnqueuer {
  enqueue(payload: SourceCollectPayload): Promise<void>;
}

export async function listSources(db: Database) {
  return db.select().from(sources).orderBy(desc(sources.createdAt));
}

export async function getSourceById(db: Database, sourceId: string) {
  const [source] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
  if (!source) {
    throw new NotFoundError("Source", sourceId);
  }
  const logs = await db
    .select()
    .from(sourceFetchLogs)
    .where(eq(sourceFetchLogs.sourceId, sourceId))
    .orderBy(desc(sourceFetchLogs.startedAt))
    .limit(20);

  return { source, fetchLogs: logs };
}

export async function createSource(
  db: Database,
  adminUserId: string,
  input: {
    name: string;
    baseUrl: string;
    sourceType: string;
    endpointUrl: string;
    reliabilityLevel: string;
    licenseType: string;
    permittedUseNotes?: string | null;
    supportedCategories?: string[];
    isActive?: boolean;
    // Off unless an operator has established that this publisher's imagery may be republished:
    // a public feed does not license the photography inside it.
    imageUseAllowed?: boolean;
    collectionIntervalSeconds?: number;
    credentialReference?: string | null;
  },
  options: { allowLocalhost?: boolean } = {},
) {
  assertSafeSourceUrl(input.baseUrl, options);
  assertSafeSourceUrl(input.endpointUrl, options);

  const existing = await db
    .select()
    .from(sources)
    .where(eq(sources.endpointUrl, input.endpointUrl.trim()))
    .limit(1);
  if (existing.length > 0) {
    throw new ConflictError(`Source endpoint "${input.endpointUrl}" already exists`);
  }

  const [created] = await db
    .insert(sources)
    .values({
      name: input.name.trim(),
      baseUrl: input.baseUrl.trim(),
      sourceType: input.sourceType,
      endpointUrl: input.endpointUrl.trim(),
      reliabilityLevel: input.reliabilityLevel,
      licenseType: input.licenseType.trim(),
      permittedUseNotes: input.permittedUseNotes?.trim() || null,
      supportedCategories: input.supportedCategories ?? [],
      isActive: input.isActive ?? true,
      imageUseAllowed: input.imageUseAllowed ?? false,
      collectionIntervalSeconds: input.collectionIntervalSeconds ?? 900,
      credentialReference: input.credentialReference?.trim() || null,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to create source");
  }

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "source.create",
    resourceType: "source",
    resourceId: created.id,
    metadata: { name: created.name, endpointUrl: created.endpointUrl },
  });

  return created;
}

export async function updateSource(
  db: Database,
  adminUserId: string,
  sourceId: string,
  patch: {
    name?: string;
    baseUrl?: string;
    sourceType?: string;
    endpointUrl?: string;
    reliabilityLevel?: string;
    licenseType?: string;
    permittedUseNotes?: string | null;
    supportedCategories?: string[];
    isActive?: boolean;
    imageUseAllowed?: boolean;
    collectionIntervalSeconds?: number;
    credentialReference?: string | null;
  },
  options: { allowLocalhost?: boolean } = {},
) {
  const [existing] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
  if (!existing) {
    throw new NotFoundError("Source", sourceId);
  }

  if (patch.baseUrl !== undefined) {
    assertSafeSourceUrl(patch.baseUrl, options);
  }
  if (patch.endpointUrl !== undefined) {
    assertSafeSourceUrl(patch.endpointUrl, options);
  }

  const [updated] = await db
    .update(sources)
    .set({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl.trim() } : {}),
      ...(patch.sourceType !== undefined ? { sourceType: patch.sourceType } : {}),
      ...(patch.endpointUrl !== undefined ? { endpointUrl: patch.endpointUrl.trim() } : {}),
      ...(patch.reliabilityLevel !== undefined ? { reliabilityLevel: patch.reliabilityLevel } : {}),
      ...(patch.licenseType !== undefined ? { licenseType: patch.licenseType.trim() } : {}),
      ...(patch.permittedUseNotes !== undefined
        ? { permittedUseNotes: patch.permittedUseNotes }
        : {}),
      ...(patch.supportedCategories !== undefined
        ? { supportedCategories: patch.supportedCategories }
        : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
      ...(patch.imageUseAllowed !== undefined ? { imageUseAllowed: patch.imageUseAllowed } : {}),
      ...(patch.collectionIntervalSeconds !== undefined
        ? { collectionIntervalSeconds: patch.collectionIntervalSeconds }
        : {}),
      ...(patch.credentialReference !== undefined
        ? { credentialReference: patch.credentialReference }
        : {}),
      updatedAt: utcNow(),
    })
    .where(eq(sources.id, sourceId))
    .returning();

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "source.update",
    resourceType: "source",
    resourceId: sourceId,
    metadata: patch,
  });

  return updated;
}

export async function deleteSource(db: Database, adminUserId: string, sourceId: string) {
  const [existing] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
  if (!existing) {
    throw new NotFoundError("Source", sourceId);
  }

  await db.delete(sources).where(eq(sources.id, sourceId));
  await recordAdminAction(db, {
    userId: adminUserId,
    action: "source.delete",
    resourceType: "source",
    resourceId: sourceId,
    metadata: { name: existing.name },
  });
}

export async function triggerSourceCollection(
  db: Database,
  enqueuer: SourceCollectEnqueuer,
  adminUserId: string,
  sourceId: string,
) {
  const [source] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
  if (!source) {
    throw new NotFoundError("Source", sourceId);
  }

  const [jobRow] = await db
    .insert(processingJobs)
    .values({
      jobType: "source.collect",
      idempotencyKey: `manual:${sourceId}:${Date.now()}`,
      payload: { sourceId, triggeredBy: "manual" },
      status: "PENDING",
      maxAttempts: 3,
    })
    .returning();

  if (!jobRow) {
    throw new Error("Failed to record processing job");
  }

  await enqueuer.enqueue({
    sourceId,
    triggeredBy: "manual",
    processingJobId: jobRow.id,
  });

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "source.collect.trigger",
    resourceType: "source",
    resourceId: sourceId,
    metadata: { processingJobId: jobRow.id },
  });

  return { processingJobId: jobRow.id, status: "PENDING" as const };
}
