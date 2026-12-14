import { adminAuditLogs, type Database } from "@football-reporter/database";

export interface AuditEntryInput {
  userId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}

export async function recordAdminAction(db: Database, input: AuditEntryInput) {
  await db.insert(adminAuditLogs).values({
    userId: input.userId,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    metadata: input.metadata ?? {},
  });
}
