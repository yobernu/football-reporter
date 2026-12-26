import type { ReliabilityLevel, SourceType } from "@football-reporter/core";

/**
 * Headers the collector identifies itself with on every feed request.
 *
 * Kept here, not inline in a provider, because `scripts/verify-sources.ts` must send exactly
 * what the collector sends: several publishers serve a bot-filter page to a declared automated
 * client, so a feed checked with different headers has not really been checked.
 *
 * The User-Agent is honest on purpose. If a publisher blocks it, that is their answer, and the
 * feed belongs in OMITTED_SOURCES rather than behind a browser disguise.
 */
export const COLLECTOR_ACCEPT_HEADER =
  "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9";

export const COLLECTOR_VERSION = "1.0";

/**
 * Identifies the collector, with a contact URL when the deployment provides one so publishers
 * can reach the operator. Falls back to a bare product identifier.
 */
export function collectorUserAgent(contactUrl = process.env.SOURCE_COLLECTOR_CONTACT_URL): string {
  const contact = contactUrl?.trim();
  return contact
    ? `FootballReporterBot/${COLLECTOR_VERSION} (+${contact})`
    : `FootballReporterBot/${COLLECTOR_VERSION}`;
}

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
  /** The feed's own lead image, already SSRF-checked. Null when the feed carries none. */
  leadImageUrl: string | null;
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
  leadImageUrl: string | null;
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
