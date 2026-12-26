import {
  BIG_SIX_CLUBS,
  EDITORIAL_CATEGORIES,
  normalizeAlias,
  teamBadgePath,
} from "@football-reporter/core";
import { eq } from "drizzle-orm";
import { createDb, type Database } from "./db";
import { SOURCE_CATALOG } from "./source-catalog";
import { editorialPolicies, sources, teamAliases, teams } from "./schema/index";

/**
 * Default publishing policy per category.
 *
 * V1 shipped every category as "manual review, never auto-publish", which made an automated
 * newsroom that could not publish anything. These defaults are graded by how much damage a
 * wrong call does: factual, quickly-falsifiable categories publish themselves once two
 * independent outlets agree, while interpretation and anything touching a transfer waits for a
 * human.
 *
 * `minimumEvidenceLevel` is checked against the story's verification status, so transfers
 * requiring `official` cannot auto-publish on press reports alone, however many outlets repeat
 * them (BR-002). `maxPublishesPerHour` is the circuit breaker: a feed that floods must not take
 * the front page with it.
 */
export interface CategoryPolicy {
  minimumEvidenceLevel: string;
  minimumImportanceScore: string;
  automaticPublishEnabled: boolean;
  requiresManualReview: boolean;
  maxPublishesPerHour: number | null;
}

export const DEFAULT_CATEGORY_POLICY: CategoryPolicy = {
  minimumEvidenceLevel: "strong",
  minimumImportanceScore: "50.00",
  automaticPublishEnabled: false,
  requiresManualReview: true,
  maxPublishesPerHour: null,
};

export const CATEGORY_POLICIES: Record<string, CategoryPolicy> = {
  "breaking-news": {
    minimumEvidenceLevel: "strong",
    minimumImportanceScore: "60.00",
    automaticPublishEnabled: true,
    requiresManualReview: false,
    maxPublishesPerHour: 6,
  },
  "club-news": {
    minimumEvidenceLevel: "strong",
    minimumImportanceScore: "50.00",
    automaticPublishEnabled: true,
    requiresManualReview: false,
    maxPublishesPerHour: 8,
  },
  "match-reports": {
    minimumEvidenceLevel: "strong",
    minimumImportanceScore: "45.00",
    automaticPublishEnabled: true,
    requiresManualReview: false,
    maxPublishesPerHour: 10,
  },
  "match-previews": {
    minimumEvidenceLevel: "strong",
    minimumImportanceScore: "45.00",
    automaticPublishEnabled: true,
    requiresManualReview: false,
    maxPublishesPerHour: 10,
  },
  "injuries-and-suspensions": {
    minimumEvidenceLevel: "strong",
    minimumImportanceScore: "50.00",
    automaticPublishEnabled: true,
    requiresManualReview: false,
    maxPublishesPerHour: 6,
  },
  "player-news": {
    minimumEvidenceLevel: "strong",
    minimumImportanceScore: "55.00",
    automaticPublishEnabled: true,
    requiresManualReview: false,
    maxPublishesPerHour: 6,
  },
  // Official-only. No rumour, however widely repeated, becomes an automatic article (BR-002).
  transfers: {
    minimumEvidenceLevel: "official",
    minimumImportanceScore: "60.00",
    automaticPublishEnabled: true,
    requiresManualReview: false,
    maxPublishesPerHour: 4,
  },
  // Interpretation, not fact reporting: a human reads these before readers do.
  analysis: DEFAULT_CATEGORY_POLICY,
  "international-football": DEFAULT_CATEGORY_POLICY,
  "football-business-and-governance": DEFAULT_CATEGORY_POLICY,
};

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
        logoUrl: teamBadgePath(club.slug),
        isMonitored: true,
      })
      .onConflictDoNothing({ target: teams.slug });

    const [team] = await db.select().from(teams).where(eq(teams.slug, club.slug)).limit(1);
    if (!team) {
      continue;
    }

    // Backfills installs seeded before badges existed, without overwriting a logo an operator
    // has pointed at licensed artwork of their own.
    if (!team.logoUrl) {
      await db
        .update(teams)
        .set({ logoUrl: teamBadgePath(club.slug) })
        .where(eq(teams.id, team.id));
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
    const policy = CATEGORY_POLICIES[category.slug] ?? DEFAULT_CATEGORY_POLICY;
    await db
      .insert(editorialPolicies)
      .values({
        category: category.slug,
        minimumEvidenceLevel: policy.minimumEvidenceLevel,
        minimumImportanceScore: policy.minimumImportanceScore,
        maxPublishesPerHour: policy.maxPublishesPerHour,
        automaticPublishEnabled: policy.automaticPublishEnabled,
        requiresManualReview: policy.requiresManualReview,
        globalKillSwitch: false,
        isActive: true,
      })
      .onConflictDoNothing({ target: editorialPolicies.category });
  }
}

/**
 * Idempotently seeds the verified source catalog.
 *
 * Only inserts: an operator who has retuned an interval, deactivated a feed, or edited notes in
 * the admin console keeps those changes across a re-seed. Removing a feed from the catalog does
 * not delete it from an existing install either — that is a deliberate admin action.
 */
export async function seedSources(db: Database) {
  for (const source of SOURCE_CATALOG) {
    await db
      .insert(sources)
      .values({
        name: source.name,
        baseUrl: source.baseUrl,
        sourceType: source.sourceType,
        endpointUrl: source.endpointUrl,
        publisherKey: source.publisherKey,
        reliabilityLevel: source.reliabilityLevel,
        licenseType: source.licenseType,
        permittedUseNotes: source.permittedUseNotes,
        supportedCategories: source.supportedCategories,
        isActive: true,
        collectionIntervalSeconds: source.collectionIntervalSeconds,
      })
      .onConflictDoNothing({ target: sources.endpointUrl });
  }
}

if (import.meta.main) {
  const { db, client } = createDb();
  try {
    await seedReferenceData(db);
    await seedSources(db);
    console.info(
      JSON.stringify({
        level: "info",
        pkg: "database",
        sources: SOURCE_CATALOG.length,
        msg: "reference seed complete",
      }),
    );
  } finally {
    await client.end();
  }
}
