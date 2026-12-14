import { utcNow } from "@football-reporter/core";
import { eq, sources, type Database } from "@football-reporter/database";

/** Returns active sources whose collection interval has elapsed since last attempt. */
export async function findDueSources(db: Database, now = utcNow()) {
  const activeSources = await db.select().from(sources).where(eq(sources.isActive, true));

  return activeSources.filter((source) => {
    const lastAttempt = source.lastSuccessAt ?? source.lastFailureAt;
    if (!lastAttempt) {
      return true;
    }
    const elapsedSeconds = (now.getTime() - lastAttempt.getTime()) / 1000;
    return elapsedSeconds >= source.collectionIntervalSeconds;
  });
}
