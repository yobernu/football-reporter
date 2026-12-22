import { z } from "zod";

export const EDITORIAL_CATEGORIES = [
  { slug: "breaking-news", name: "Breaking News" },
  { slug: "transfers", name: "Transfers" },
  { slug: "match-reports", name: "Match Reports" },
  { slug: "match-previews", name: "Match Previews" },
  { slug: "club-news", name: "Club News" },
  { slug: "player-news", name: "Player News" },
  { slug: "injuries-and-suspensions", name: "Injuries and Suspensions" },
  { slug: "analysis", name: "Analysis" },
  { slug: "international-football", name: "International Football" },
  { slug: "football-business-and-governance", name: "Football Business and Governance" },
] as const;

export type EditorialCategorySlug = (typeof EDITORIAL_CATEGORIES)[number]["slug"];

export const TRANSFER_STAGES = [
  "rumor",
  "club_interest",
  "negotiations",
  "agreement",
  "medical",
  "official",
  "completed",
] as const;

export type TransferStage = (typeof TRANSFER_STAGES)[number];
export const transferStageSchema = z.enum(TRANSFER_STAGES);

export const EVIDENCE_LEVELS = ["official", "strong", "moderate", "weak", "conflicting"] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];
export const evidenceLevelSchema = z.enum(EVIDENCE_LEVELS);

export const SOURCE_TYPES = ["rss", "atom", "rest_api", "official_feed"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export const sourceTypeSchema = z.enum(SOURCE_TYPES);

export const RELIABILITY_LEVELS = ["official", "high", "medium", "low"] as const;
export type ReliabilityLevel = (typeof RELIABILITY_LEVELS)[number];
export const reliabilityLevelSchema = z.enum(RELIABILITY_LEVELS);

export const REPORT_TYPES = [
  "breaking_news",
  "transfer_update",
  "match_preview",
  "match_report",
  "club_update",
  "injury_update",
  "analysis",
  "roundup",
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const CONFIRMATION_STATUSES = [
  "official",
  "confirmed",
  "reported",
  "attributed_report",
  "rumor",
  "disputed",
] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

/**
 * V1 publishes to the website only. The platform column and the
 * `UNIQUE(report_id, platform)` constraint keep the model extensible without
 * implementing social integrations.
 */
export const WEBSITE_PLATFORM = "website";
export const PUBLICATION_PLATFORMS = [WEBSITE_PLATFORM] as const;
export type PublicationPlatform = (typeof PUBLICATION_PLATFORMS)[number];
