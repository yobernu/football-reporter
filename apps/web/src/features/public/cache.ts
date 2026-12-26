/**
 * Cache policy for the public newsroom.
 *
 * Every public read used to be `no-store`, so each reader request reached Postgres. These
 * windows are the ceiling on staleness if nothing else happens; in practice the worker calls
 * `POST /api/revalidate` the moment an article is published, updated or corrected, so the
 * tagged surfaces refresh immediately. The window is the backstop for anything the webhook
 * misses — a failed call, a surface the tags did not cover — not the primary mechanism.
 *
 * The tag names themselves come from `@football-reporter/core`, because the worker has to name
 * exactly the same strings when it asks for a purge.
 */
export { CACHE_TAGS, tagsForArticle } from "@football-reporter/core";

export const REVALIDATE_SECONDS = {
  /** The front page turns over fastest and is the one readers return to. */
  home: 60,
  /** Category, club and transfer indexes. */
  list: 120,
  /** A published article changes only on an update or a correction, both of which purge it. */
  article: 300,
  /** Category and club listings: slow-moving reference data. */
  reference: 3_600,
} as const;
