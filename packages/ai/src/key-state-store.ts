import { aiKeyStates, and, eq, notInArray, type Database } from "@football-reporter/database";
import type { ApiKeyState, ApiKeyStateStore, ApiKeyStatus } from "./key-pool";

const KEY_STATUSES = new Set<ApiKeyStatus>(["available", "cooling", "exhausted", "disabled"]);

function toStatus(raw: string): ApiKeyStatus {
  return KEY_STATUSES.has(raw as ApiKeyStatus) ? (raw as ApiKeyStatus) : "available";
}

/**
 * Persists key quota state in PostgreSQL.
 *
 * Writes are upserts keyed on the key's hash, so two workers racing on the same key converge on
 * the later write rather than one of them silently winning a read-modify-write. Reads happen
 * once, at boot; the pool is the authority afterwards and writes through on every transition.
 *
 * Nothing here is allowed to fail a call. A store that is unreachable costs the newsroom its
 * memory of which keys are spent — one wasted request per key after a restart — and that is a
 * far better outcome than a database blip stopping the pipeline.
 */
export class PostgresApiKeyStateStore implements ApiKeyStateStore {
  constructor(private readonly db: Database) {}

  async load(provider: string): Promise<ApiKeyState[]> {
    const rows = await this.db.select().from(aiKeyStates).where(eq(aiKeyStates.provider, provider));

    return rows.map((row) => ({
      keyHash: row.keyHash,
      label: row.label,
      fingerprint: row.fingerprint,
      status: toStatus(row.status),
      cooldownUntil: row.cooldownUntil,
      reason: row.reason,
      successCount: row.successCount,
      failureCount: row.failureCount,
      lastUsedAt: row.lastUsedAt,
      lastErrorAt: row.lastErrorAt,
    }));
  }

  async save(provider: string, state: ApiKeyState): Promise<void> {
    await this.db
      .insert(aiKeyStates)
      .values({
        keyHash: state.keyHash,
        provider,
        label: state.label,
        fingerprint: state.fingerprint,
        status: state.status,
        cooldownUntil: state.cooldownUntil,
        reason: state.reason,
        successCount: state.successCount,
        failureCount: state.failureCount,
        lastUsedAt: state.lastUsedAt,
        lastErrorAt: state.lastErrorAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: aiKeyStates.keyHash,
        set: {
          provider,
          label: state.label,
          fingerprint: state.fingerprint,
          status: state.status,
          cooldownUntil: state.cooldownUntil,
          reason: state.reason,
          successCount: state.successCount,
          failureCount: state.failureCount,
          lastUsedAt: state.lastUsedAt,
          lastErrorAt: state.lastErrorAt,
          updatedAt: new Date(),
        },
      });
  }
}

/**
 * Forgets keys the operator has removed.
 *
 * Without this, a key rotated out of the configuration keeps its row forever, and the
 * operations page shows it alongside the live keys — with a label that has since been reused,
 * because labels are positional. Two rows reading `gemini-1` with different fingerprints is
 * exactly the confusion an operator does not need while working out why nothing is publishing.
 *
 * Called at boot, after hydration, with the keys actually configured. Passing an empty list
 * removes every row for the provider, which is the right answer when the keys are all gone.
 */
export async function pruneRemovedKeys(
  db: Database,
  provider: string,
  liveKeyHashes: readonly string[],
): Promise<number> {
  const result = await db
    .delete(aiKeyStates)
    .where(
      liveKeyHashes.length === 0
        ? eq(aiKeyStates.provider, provider)
        : and(
            eq(aiKeyStates.provider, provider),
            notInArray(aiKeyStates.keyHash, [...liveKeyHashes]),
          ),
    )
    .returning({ keyHash: aiKeyStates.keyHash });

  return result.length;
}

export interface AiKeyHealth {
  provider: string;
  label: string;
  fingerprint: string;
  status: ApiKeyStatus;
  cooldownUntil: string | null;
  reason: string | null;
  successCount: number;
  failureCount: number;
  lastUsedAt: string | null;
}

export interface AiKeyHealthSummary {
  keys: AiKeyHealth[];
  total: number;
  available: number;
  /** When the next spent key recovers, or null when one is usable now (or none can recover). */
  nextAvailableAt: string | null;
}

/**
 * Key health for the operations console, read from the table rather than from the worker.
 *
 * The API process never holds the keys and never calls a provider, so this is the only view it
 * can have — and it is the view that matters to an operator: how many keys still have quota,
 * and when the newsroom starts writing again if none do.
 *
 * A cooldown that has already passed is reported as available here, exactly as the pool would
 * treat it, so the console does not show a key as spent minutes after it recovered.
 */
export async function getAiKeyHealth(db: Database, now = new Date()): Promise<AiKeyHealthSummary> {
  const rows = await db.select().from(aiKeyStates);

  const keys = rows
    .map((row) => {
      const recovered =
        (row.status === "cooling" || row.status === "exhausted") &&
        (!row.cooldownUntil || row.cooldownUntil.getTime() <= now.getTime());
      const status = recovered ? "available" : toStatus(row.status);

      return {
        provider: row.provider,
        label: row.label,
        fingerprint: row.fingerprint,
        status,
        cooldownUntil: status === "available" ? null : (row.cooldownUntil?.toISOString() ?? null),
        reason: status === "available" ? null : row.reason,
        successCount: row.successCount,
        failureCount: row.failureCount,
        lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      } satisfies AiKeyHealth;
    })
    .toSorted((a, b) => a.label.localeCompare(b.label));

  const available = keys.filter((key) => key.status === "available").length;
  const deadlines = keys
    .map((key) => key.cooldownUntil)
    .filter((value): value is string => value !== null)
    .map((value) => Date.parse(value))
    .filter((value) => !Number.isNaN(value));

  return {
    keys,
    total: keys.length,
    available,
    nextAvailableAt:
      available > 0 || deadlines.length === 0
        ? null
        : new Date(Math.min(...deadlines)).toISOString(),
  };
}
