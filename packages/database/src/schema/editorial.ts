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
import { newsItems } from "./ingestion";

export const stories = pgTable(
  "stories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    summary: text("summary"),
    primaryCategory: text("primary_category").notNull(),
    storyType: text("story_type").notNull().default("news"),
    transferStage: text("transfer_stage"),
    importanceScore: numeric("importance_score", { precision: 5, scale: 2 })
      .notNull()
      .default("0.00"),
    verificationStatus: text("verification_status").notNull().default("weak"),
    processingStatus: text("processing_status").notNull().default("NEW"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastUpdatedAt: timestamp("last_updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("stories_status_idx").on(table.processingStatus, table.verificationStatus),
    index("stories_category_idx").on(table.primaryCategory),
  ],
);

export const storyNewsItems = pgTable(
  "story_news_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    newsItemId: uuid("news_item_id")
      .notNull()
      .references(() => newsItems.id, { onDelete: "cascade" }),
    relationshipType: text("relationship_type").notNull().default("primary"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("story_news_items_unique_idx").on(table.storyId, table.newsItemId)],
);

export const evidence = pgTable(
  "evidence",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    newsItemId: uuid("news_item_id")
      .notNull()
      .references(() => newsItems.id, { onDelete: "cascade" }),
    claimText: text("claim_text").notNull(),
    evidenceLevel: text("evidence_level").notNull(),
    sourceIndependenceGroup: text("source_independence_group").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull().default("0.500"),
    evaluationReason: text("evaluation_reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("evidence_story_idx").on(table.storyId)],
);

export const storyEntities = pgTable(
  "story_entities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    relevance: numeric("relevance", { precision: 4, scale: 3 }).notNull().default("1.000"),
  },
  (table) => [
    index("story_entities_story_idx").on(table.storyId),
    index("story_entities_lookup_idx").on(table.entityType, table.entityId),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    summary: text("summary").notNull(),
    body: text("body").notNull(),
    primaryCategory: text("primary_category").notNull(),
    reportType: text("report_type").notNull(),
    confirmationStatus: text("confirmation_status").notNull(),
    editorialStatus: text("editorial_status").notNull().default("DRAFT"),
    publicationStatus: text("publication_status").notNull().default("UNPUBLISHED"),
    rejectionReason: text("rejection_reason"),
    generatedBy: text("generated_by").notNull().default("ai"),
    promptVersion: text("prompt_version"),
    modelName: text("model_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("reports_story_idx").on(table.storyId),
    index("reports_status_idx").on(table.editorialStatus, table.publicationStatus),
    // Full-text search over published articles (FR-WEB-010).
    index("reports_search_idx").using(
      "gin",
      sql`to_tsvector('english', ${table.title} || ' ' || ${table.summary} || ' ' || ${table.body})`,
    ),
  ],
);

export const reportSources = pgTable(
  "report_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    newsItemId: uuid("news_item_id")
      .notNull()
      .references(() => newsItems.id, { onDelete: "cascade" }),
    evidenceId: uuid("evidence_id")
      .notNull()
      .references(() => evidence.id, { onDelete: "cascade" }),
    attributionText: text("attribution_text").notNull(),
  },
  (table) => [index("report_sources_report_idx").on(table.reportId)],
);

export const reportRevisions = pgTable(
  "report_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    body: text("body").notNull(),
    revisionReason: text("revision_reason").notNull(),
    // "edit" is pre-publication and stays internal; "correction" and "retraction"
    // happen after publication and are disclosed to readers (FR-CORRECT-006).
    revisionType: text("revision_type").notNull().default("edit"),
    editedBy: text("edited_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("report_revisions_report_idx").on(table.reportId)],
);

export const publications = pgTable(
  "publications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    platform: text("platform").notNull().default("website"),
    status: text("status").notNull().default("PUBLISHED"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    unpublishedAt: timestamp("unpublished_at", { withTimezone: true }),
    publicUrl: text("public_url").notNull(),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("publications_report_platform_idx").on(table.reportId, table.platform),
    index("publications_status_published_idx").on(table.status, table.publishedAt),
  ],
);

export const aiRuns = pgTable("ai_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskType: text("task_type").notNull(),
  provider: text("provider").notNull(),
  modelName: text("model_name").notNull(),
  promptVersion: text("prompt_version").notNull(),
  inputReference: text("input_reference").notNull(),
  outputReference: text("output_reference"),
  status: text("status").notNull(),
  errorMessage: text("error_message"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const processingJobs = pgTable(
  "processing_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobType: text("job_type").notNull(),
    idempotencyKey: text("idempotency_key"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("processing_jobs_status_type_idx").on(table.status, table.jobType),
    uniqueIndex("processing_jobs_idempotency_idx").on(table.idempotencyKey),
  ],
);

export const editorialPolicies = pgTable("editorial_policies", {
  id: uuid("id").defaultRandom().primaryKey(),
  category: text("category").notNull().unique(),
  minimumEvidenceLevel: text("minimum_evidence_level").notNull().default("strong"),
  automaticPublishEnabled: boolean("automatic_publish_enabled").notNull().default(false),
  requiresManualReview: boolean("requires_manual_review").notNull().default(true),
  globalKillSwitch: boolean("global_kill_switch").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
