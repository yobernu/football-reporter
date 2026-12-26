import { clampExcerpt, toUtcDate } from "@football-reporter/core";
import { z } from "zod";
import { assertSafeSourceUrl } from "./normalize";
import type { FetchResult, RawFetchedItem, SourceConfig, SourceProvider } from "./types";

const restItemSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  url: z.string().url(),
  title: z.string().min(1),
  summary: z.string().optional().nullable(),
  excerpt: z.string().optional().nullable(),
  author: z.string().optional().nullable(),
  publishedAt: z.string().optional().nullable(),
});

const restPayloadSchema = z.union([
  z.array(restItemSchema),
  z.object({ items: z.array(restItemSchema) }),
  z.object({ articles: z.array(restItemSchema) }),
]);

/** Configurable REST JSON feed adapter using env-backed credential references. */
export class RestSourceProvider implements SourceProvider {
  constructor(
    private readonly fetchFn: typeof fetch = fetch,
    private readonly options: { allowLocalhost?: boolean; timeoutMs?: number } = {},
  ) {}

  supports(sourceType: string): boolean {
    return sourceType === "rest_api";
  }

  async fetchItems(source: SourceConfig): Promise<FetchResult> {
    const safeUrl = assertSafeSourceUrl(source.endpointUrl, {
      allowLocalhost: this.options.allowLocalhost,
    });

    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "FootballReporterBot/1.0 (+editorial-newsroom)",
    };

    if (source.credentialReference) {
      const secret = process.env[source.credentialReference];
      if (!secret) {
        throw new Error(
          `Missing environment credential "${source.credentialReference}" for source ${source.name}`,
        );
      }
      headers.Authorization = `Bearer ${secret}`;
    }

    const response = await this.fetchFn(safeUrl.toString(), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
    });

    if (!response.ok) {
      throw new Error(`REST source fetch failed with HTTP ${response.status} for ${source.name}`);
    }

    const parsed = restPayloadSchema.parse(await response.json());
    const rawList = Array.isArray(parsed)
      ? parsed
      : "items" in parsed
        ? parsed.items
        : parsed.articles;

    const items: RawFetchedItem[] = rawList.map((entry) => ({
      externalId: entry.id !== undefined ? String(entry.id) : null,
      originalUrl: entry.url,
      title: entry.title,
      description: clampExcerpt(entry.excerpt ?? entry.summary ?? "", 500) || null,
      author: entry.author ?? null,
      // REST adapters have no agreed image field; imagery comes from feeds today.
      leadImageUrl: null,
      publishedAt: toUtcDate(entry.publishedAt),
      metadata: { adapter: "rest_api" },
    }));

    return {
      notModified: false,
      httpStatus: response.status,
      etag: response.headers.get("etag"),
      lastModified: response.headers.get("last-modified"),
      items,
    };
  }
}
