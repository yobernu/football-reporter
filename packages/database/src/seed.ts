import { BIG_SIX_CLUBS, EDITORIAL_CATEGORIES, normalizeAlias } from "@football-reporter/core";
import { eq } from "drizzle-orm";
import { createDb, type Database } from "./db";
import { editorialPolicies, teamAliases, teams } from "./schema/index";

/** Idempotently seeds initial Big Six clubs, team aliases, and default editorial policies. */
export async function seedReferenceData(db: Database) {
  for (const club of BIG_SIX_CLUBS) {
    await db
      .insert(teams)
      .values({
        name: club.name,
        slug: club.slug,
        shortName: club.shortName,
        country: "England",
        isMonitored: true,
      })
      .onConflictDoNothing({ target: teams.slug });

    const [team] = await db.select().from(teams).where(eq(teams.slug, club.slug)).limit(1);
    if (!team) {
      continue;
    }

    for (const alias of club.aliases) {
      await db
        .insert(teamAliases)
        .values({
          teamId: team.id,
          alias,
          normalizedAlias: normalizeAlias(alias),
        })
        .onConflictDoNothing({ target: teamAliases.normalizedAlias });
    }
  }

  for (const category of EDITORIAL_CATEGORIES) {
    const isTransfer = category.slug === "transfers";
    await db
      .insert(editorialPolicies)
      .values({
        category: category.slug,
        minimumEvidenceLevel: isTransfer ? "official" : "strong",
        automaticPublishEnabled: false,
        requiresManualReview: true,
        globalKillSwitch: false,
        isActive: true,
      })
      .onConflictDoNothing({ target: editorialPolicies.category });
  }
}

if (import.meta.main) {
  const { db, client } = createDb();
  try {
    await seedReferenceData(db);
    console.info(
      JSON.stringify({ level: "info", pkg: "database", msg: "reference seed complete" }),
    );
  } finally {
    await client.end();
  }
}
