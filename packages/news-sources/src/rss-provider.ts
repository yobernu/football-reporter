import { clampExcerpt, toUtcDate } from "@football-reporter/core";
import { XMLParser } from "fast-xml-parser";
import { assertSafeSourceUrl } from "./normalize";
import type { FetchResult, RawFetchedItem, SourceConfig, SourceProvider } from "./types";

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: true,
});

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function readText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (node && typeof node === "object" && "#text" in node) {
    return String((node as { "#text": unknown })["#text"] ?? "");
  }
  return "";
}

function extractAtomLink(linkNode: unknown): string {
  for (const entry of toArray(linkNode)) {
    if (typeof entry === "string") {
      return entry;
    }
    if (entry && typeof entry === "object") {
      const record = entry as Record<string, unknown>;
      const rel = String(record["@_rel"] ?? "alternate");
      const href = String(record["@_href"] ?? "");
      if (href && (rel === "alternate" || !record["@_rel"])) {
        return href;
      }
    }
  }
  return "";
}

export function parseFeedXml(xml: string, baseUrl: string): RawFetchedItem[] {
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;

  // RSS 2.0 (<rss><channel><item>...</item></channel></rss>) or RDF
  const rssChannel = (parsed.rss as Record<string, unknown> | undefined)?.channel as
    | Record<string, unknown>
    | undefined;
  const rdfRoot = parsed["rdf:RDF"] as Record<string, unknown> | undefined;
  const rssItems = toArray(
    (rssChannel?.item ?? rdfRoot?.item) as Record<string, unknown>[] | undefined,
  );

  if (rssItems.length > 0) {
    return rssItems
      .map((item): RawFetchedItem | null => {
        const rawLink = readText(item.link).trim();
        const title = readText(item.title).trim();
        if (!rawLink || !title) {
          return null;
        }
        const originalUrl = new URL(rawLink, baseUrl).toString();
        const guid = readText(item.guid).trim() || null;
        const description = readText(item.description || item["content:encoded"]).trim() || null;
        const author = readText(item.author || item["dc:creator"]).trim() || null;
        const publishedAt = toUtcDate(readText(item.pubDate || item["dc:date"]));

        return {
          externalId: guid,
          originalUrl,
          title,
          description: description ? clampExcerpt(description, 500) : null,
          author,
          publishedAt,
          metadata: {
            categories: toArray(item.category).map(readText).filter(Boolean),
          },
        };
      })
      .filter((item): item is RawFetchedItem => item !== null);
  }

  // Atom (<feed><entry>...</entry></feed>)
  const atomFeed = parsed.feed as Record<string, unknown> | undefined;
  const atomEntries = toArray(atomFeed?.entry as Record<string, unknown>[] | undefined);
  return atomEntries
    .map((entry): RawFetchedItem | null => {
      const rawLink = extractAtomLink(entry.link).trim();
      const title = readText(entry.title).trim();
      if (!rawLink || !title) {
        return null;
      }
      const originalUrl = new URL(rawLink, baseUrl).toString();
      const id = readText(entry.id).trim() || null;
      const summary = readText(entry.summary || entry.content).trim() || null;
      const authorObj = entry.author as Record<string, unknown> | undefined;
      const author = readText(authorObj?.name ?? entry.author).trim() || null;
      const publishedAt = toUtcDate(readText(entry.published || entry.updated));

      return {
        externalId: id,
        originalUrl,
        title,
        description: summary ? clampExcerpt(summary, 500) : null,
        author,
        publishedAt,
        metadata: {
          categories: toArray(entry.category)
            .map((cat) =>
              cat && typeof cat === "object"
                ? String((cat as Record<string, unknown>)["@_term"] ?? "")
                : readText(cat),
            )
            .filter(Boolean),
        },
      };
    })
    .filter((item): item is RawFetchedItem => item !== null);
}

export class RssSourceProvider implements SourceProvider {
  constructor(
    private readonly fetchFn: typeof fetch = fetch,
    private readonly options: { allowLocalhost?: boolean; timeoutMs?: number } = {},
  ) {}

  supports(sourceType: string): boolean {
    return sourceType === "rss" || sourceType === "atom" || sourceType === "official_feed";
  }

  async fetchItems(source: SourceConfig): Promise<FetchResult> {
    const safeUrl = assertSafeSourceUrl(source.endpointUrl, {
      allowLocalhost: this.options.allowLocalhost,
    });

    const headers: Record<string, string> = {
      Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9",
      "User-Agent": "FootballReporterBot/1.0 (+editorial-newsroom)",
    };
    if (source.etag) {
      headers["If-None-Match"] = source.etag;
    }
    if (source.lastModifiedHeader) {
      headers["If-Modified-Since"] = source.lastModifiedHeader;
    }

    const response = await this.fetchFn(safeUrl.toString(), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
    });

    if (response.status === 304) {
      return {
        notModified: true,
        httpStatus: 304,
        etag: response.headers.get("etag") ?? source.etag,
        lastModified: response.headers.get("last-modified") ?? source.lastModifiedHeader,
        items: [],
      };
    }

    if (!response.ok) {
      throw new Error(`Feed fetch failed with HTTP ${response.status} for ${source.name}`);
    }

    const xml = await response.text();
    const items = parseFeedXml(xml, source.baseUrl || safeUrl.origin);

    return {
      notModified: false,
      httpStatus: response.status,
      etag: response.headers.get("etag"),
      lastModified: response.headers.get("last-modified"),
      items,
    };
  }
}
