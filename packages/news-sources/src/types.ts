import type { ReliabilityLevel, SourceType } from "@football-reporter/core";

export interface SourceConfig {
  id: string;
  name: string;
  baseUrl: string;
  sourceType: SourceType | string;
  endpointUrl: string;
  reliabilityLevel: ReliabilityLevel | string;
  licenseType: string;
  etag?: string | null;
  lastModifiedHeader?: string | null;
  credentialReference?: string | null;
}

export interface RawFetchedItem {
  externalId: string | null;
  originalUrl: string;
  title: string;
  description: string | null;
  author: string | null;
  publishedAt: Date | null;
  metadata: Record<string, unknown>;
}

export interface NormalizedNewsItem {
  sourceId: string;
  externalId: string | null;
  originalUrl: string;
  canonicalUrl: string;
  originalTitle: string;
  description: string | null;
  permittedExcerpt: string;
  author: string | null;
  publishedAt: Date | null;
  collectedAt: Date;
  contentHash: string;
  normalizedContentHash: string;
  sourceMetadata: Record<string, unknown>;
}

export interface FetchResult {
  notModified: boolean;
  httpStatus?: number;
  etag?: string | null;
  lastModified?: string | null;
  items: RawFetchedItem[];
}

export interface SourceProvider {
  supports(sourceType: string): boolean;
  fetchItems(source: SourceConfig): Promise<FetchResult>;
}
