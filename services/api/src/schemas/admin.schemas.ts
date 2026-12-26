import {
  evidenceLevelSchema,
  reliabilityLevelSchema,
  sourceTypeSchema,
} from "@football-reporter/core";
import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export const createTeamSchema = z.object({
  name: z.string().min(2).max(100),
  shortName: z.string().min(2).max(10),
  country: z.string().min(2).max(60).optional(),
  logoUrl: z.string().url().nullable().optional(),
  isMonitored: z.boolean().optional(),
  aliases: z.array(z.string().min(1).max(80)).optional(),
});

export const updateTeamSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  shortName: z.string().min(2).max(10).optional(),
  country: z.string().min(2).max(60).optional(),
  logoUrl: z.string().url().nullable().optional(),
  isMonitored: z.boolean().optional(),
});

export const addTeamAliasSchema = z.object({
  alias: z.string().min(1).max(80),
});

export const createSourceSchema = z.object({
  name: z.string().min(2).max(120),
  baseUrl: z.string().url(),
  sourceType: sourceTypeSchema,
  endpointUrl: z.string().url(),
  reliabilityLevel: reliabilityLevelSchema.default("medium"),
  licenseType: z.string().min(2).max(80).default("public_rss"),
  permittedUseNotes: z.string().max(500).nullable().optional(),
  supportedCategories: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
  // Off unless an operator has established that this publisher's imagery may be republished.
  // A public feed does not license the photography inside it.
  imageUseAllowed: z.boolean().optional(),
  collectionIntervalSeconds: z.number().int().min(60).max(86_400).optional(),
  credentialReference: z.string().max(120).nullable().optional(),
});

export const updateSourceSchema = createSourceSchema.partial();

export const newsItemsQuerySchema = z.object({
  sourceId: z.string().uuid().optional(),
  processingStatus: z.string().optional(),
  isDuplicate: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export const storiesQuerySchema = z.object({
  processingStatus: z.string().max(40).optional(),
  verificationStatus: z.string().max(40).optional(),
  primaryCategory: z.string().max(60).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export const mergeStorySchema = z.object({
  targetStoryId: z.string().uuid(),
});

export const splitStorySchema = z.object({
  newsItemIds: z.array(z.string().uuid()).min(1).max(50),
  title: z.string().min(3).max(200).optional(),
});

export const reportsQuerySchema = z.object({
  editorialStatus: z.string().max(40).optional(),
  publicationStatus: z.string().max(40).optional(),
  primaryCategory: z.string().max(60).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export const updateReportSchema = z
  .object({
    title: z.string().min(20).max(200).optional(),
    summary: z.string().min(50).max(500).optional(),
    body: z.string().min(300).max(20_000).optional(),
    revisionReason: z.string().min(3).max(300),
  })
  .refine(
    (value) => value.title !== undefined || value.summary !== undefined || value.body !== undefined,
    { message: "At least one of title, summary, or body must be provided" },
  );

export const rejectReportSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const updatePolicySchema = z.object({
  minimumEvidenceLevel: evidenceLevelSchema.optional(),
  automaticPublishEnabled: z.boolean().optional(),
  requiresManualReview: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const killSwitchSchema = z.object({
  engaged: z.boolean(),
  reason: z.string().min(3).max(300),
});

export const correctReportSchema = z
  .object({
    correctionReason: z.string().min(3).max(500),
    title: z.string().min(20).max(200).optional(),
    summary: z.string().min(50).max(500).optional(),
    body: z.string().min(300).max(20_000).optional(),
  })
  .refine(
    (value) => value.title !== undefined || value.summary !== undefined || value.body !== undefined,
    { message: "A correction must change the title, summary, or body" },
  );

export const retractReportSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const processingJobsQuerySchema = z.object({
  status: z.enum(["PENDING", "RUNNING", "SUCCESS", "FAILED"]).optional(),
  jobType: z.string().max(60).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
