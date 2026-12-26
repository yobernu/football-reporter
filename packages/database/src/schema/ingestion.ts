import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const sources = pgTable(
  "sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    baseUrl: text("base_url").notNull(),
    sourceType: text("source_type").notNull(),
    endpointUrl: text("endpoint_url").notNull().unique(),
    // Feeds from one publisher (BBC's main football feed and its per-club feeds, say) share a
    // publisher key so corroboration counts outlets, not feeds (BR-003). Null falls back to the
    // source id, which keeps every pre-existing row independent of every other.
    publisherKey: text("publisher_key"),
    reliabilityLevel: text("reliability_level").notNull().default("medium"),
    licenseType: text("license_type").notNull().default("public_rss"),
    permittedUseNotes: text("permitted_use_notes"),
    // Whether this publisher's feed images may be shown on our pages. Defaults to false: a feed
    // being public does not license its photography, which is usually a wire agency's. An
    // operator sets this per source only once the rights are actually established.
    imageUseAllowed: boolean("image_use_allowed").notNull().default(false),
    supportedCategories: jsonb("supported_categories").$type<string[]>().notNull().default([]),
    isActive: boolean("is_active").notNull().default(true),
    collectionIntervalSeconds: integer("collection_interval_seconds").notNull().default(900),
    credentialReference: text("credential_reference"),
    etag: text("etag"),
    lastModifiedHeader: text("last_modified_header"),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sources_active_idx").on(table.isActive),
    index("sources_publisher_idx").on(table.publisherKey),
  ],
);

export const sourceFetchLogs = pgTable(
  "source_fetch_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    itemsFound: integer("items_found").notNull().default(0),
    itemsCreated: integer("items_created").notNull().default(0),
    httpStatus: integer("http_status"),
    errorMessage: text("error_message"),
  },
  (table) => [index("source_fetch_logs_source_started_idx").on(table.sourceId, table.startedAt)],
);

export const newsItems = pgTable(
  "news_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    externalId: text("external_id"),
    originalUrl: text("original_url").notNull().unique(),
    canonicalUrl: text("canonical_url").notNull(),
    originalTitle: text("original_title").notNull(),
    description: text("description"),
    permittedExcerpt: text("permitted_excerpt").notNull(),
    author: text("author"),
    // The feed's own lead image, kept whatever the source's licence says. Storing it is not
    // publishing it: `imageUseAllowed` decides whether it can ever reach a page.
    leadImageUrl: text("lead_image_url"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
    contentHash: text("content_hash").notNull(),
    normalizedContentHash: text("normalized_content_hash").notNull(),
    isDuplicate: boolean("is_duplicate").notNull().default(false),
    duplicateOfNewsItemId: uuid("duplicate_of_news_item_id"),
    sourceMetadata: jsonb("source_metadata").$type<Record<string, unknown>>().notNull().default({}),
    processingStatus: text("processing_status").notNull().default("COLLECTED"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("news_items_source_external_idx")
      .on(table.sourceId, table.externalId)
      .where(sql`${table.externalId} IS NOT NULL`),
    uniqueIndex("news_items_source_content_hash_idx").on(table.sourceId, table.contentHash),
    index("news_items_normalized_hash_idx").on(table.normalizedContentHash),
    index("news_items_status_collected_idx").on(table.processingStatus, table.collectedAt),
    index("news_items_published_at_idx").on(table.publishedAt),
  ],
);

export const newsItemEntities = pgTable(
  "news_item_entities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    newsItemId: uuid("news_item_id")
      .notNull()
      .references(() => newsItems.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull().default("1.000"),
  },
  (table) => [index("news_item_entities_item_idx").on(table.newsItemId)],
);
