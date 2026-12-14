import {
  ConflictError,
  NotFoundError,
  normalizeAlias,
  toSlug,
  utcNow,
} from "@football-reporter/core";
import { asc, eq, teamAliases, teams, type Database } from "@football-reporter/database";
import { recordAdminAction } from "./audit.module";

export async function listTeamsWithAliases(db: Database, monitoredOnly = false) {
  const teamRows = monitoredOnly
    ? await db.select().from(teams).where(eq(teams.isMonitored, true)).orderBy(asc(teams.name))
    : await db.select().from(teams).orderBy(asc(teams.name));

  const aliasRows = await db.select().from(teamAliases).orderBy(asc(teamAliases.alias));
  const aliasMap = new Map<string, typeof aliasRows>();

  for (const row of aliasRows) {
    const list = aliasMap.get(row.teamId) ?? [];
    list.push(row);
    aliasMap.set(row.teamId, list);
  }

  return teamRows.map((team) => ({
    ...team,
    aliases: aliasMap.get(team.id) ?? [],
  }));
}

export async function createTeam(
  db: Database,
  adminUserId: string,
  input: {
    name: string;
    shortName: string;
    country?: string;
    logoUrl?: string | null;
    isMonitored?: boolean;
    aliases?: string[];
  },
) {
  const slug = toSlug(input.name);
  const existing = await db.select().from(teams).where(eq(teams.slug, slug)).limit(1);
  if (existing.length > 0) {
    throw new ConflictError(`Team with slug "${slug}" already exists`);
  }

  const [created] = await db
    .insert(teams)
    .values({
      name: input.name.trim(),
      slug,
      shortName: input.shortName.trim().toUpperCase(),
      country: input.country?.trim() || "England",
      logoUrl: input.logoUrl ?? null,
      isMonitored: input.isMonitored ?? true,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to insert team");
  }

  const aliasCandidates = new Set([input.name.trim(), ...(input.aliases ?? [])]);
  for (const alias of aliasCandidates) {
    const normalized = normalizeAlias(alias);
    if (!normalized) {
      continue;
    }
    await db
      .insert(teamAliases)
      .values({ teamId: created.id, alias: alias.trim(), normalizedAlias: normalized })
      .onConflictDoNothing({ target: teamAliases.normalizedAlias });
  }

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "team.create",
    resourceType: "team",
    resourceId: created.id,
    metadata: { name: created.name, slug: created.slug },
  });

  return created;
}

export async function updateTeam(
  db: Database,
  adminUserId: string,
  teamId: string,
  patch: {
    name?: string;
    shortName?: string;
    country?: string;
    logoUrl?: string | null;
    isMonitored?: boolean;
  },
) {
  const [existing] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
  if (!existing) {
    throw new NotFoundError("Team", teamId);
  }

  const [updated] = await db
    .update(teams)
    .set({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.shortName !== undefined ? { shortName: patch.shortName.trim().toUpperCase() } : {}),
      ...(patch.country !== undefined ? { country: patch.country.trim() } : {}),
      ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
      ...(patch.isMonitored !== undefined ? { isMonitored: patch.isMonitored } : {}),
      updatedAt: utcNow(),
    })
    .where(eq(teams.id, teamId))
    .returning();

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "team.update",
    resourceType: "team",
    resourceId: teamId,
    metadata: patch,
  });

  return updated;
}

export async function addTeamAlias(
  db: Database,
  adminUserId: string,
  teamId: string,
  alias: string,
) {
  const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
  if (!team) {
    throw new NotFoundError("Team", teamId);
  }

  const normalized = normalizeAlias(alias);
  const existing = await db
    .select()
    .from(teamAliases)
    .where(eq(teamAliases.normalizedAlias, normalized))
    .limit(1);
  if (existing.length > 0) {
    throw new ConflictError(`Alias "${alias}" is already assigned`);
  }

  const [created] = await db
    .insert(teamAliases)
    .values({
      teamId,
      alias: alias.trim(),
      normalizedAlias: normalized,
    })
    .returning();

  await recordAdminAction(db, {
    userId: adminUserId,
    action: "team_alias.create",
    resourceType: "team",
    resourceId: teamId,
    metadata: { alias },
  });

  return created;
}

export async function removeTeamAlias(
  db: Database,
  adminUserId: string,
  teamId: string,
  aliasId: string,
) {
  const [existing] = await db
    .select()
    .from(teamAliases)
    .where(eq(teamAliases.id, aliasId))
    .limit(1);

  if (!existing || existing.teamId !== teamId) {
    throw new NotFoundError("TeamAlias", aliasId);
  }

  await db.delete(teamAliases).where(eq(teamAliases.id, aliasId));
  await recordAdminAction(db, {
    userId: adminUserId,
    action: "team_alias.delete",
    resourceType: "team",
    resourceId: teamId,
    metadata: { aliasId, alias: existing.alias },
  });
}
