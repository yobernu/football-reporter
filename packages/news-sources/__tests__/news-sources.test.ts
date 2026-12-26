import { describe, expect, it } from "vitest";
import { ValidationError } from "@football-reporter/core";
import {
  RssSourceProvider,
  assertSafeSourceUrl,
  canonicalizeUrl,
  normalizeFetchedItem,
  parseFeedXml,
} from "../src";

describe("URL safety and normalization", () => {
  it("blocks private/loopback SSRF URLs by default", () => {
    expect(() => assertSafeSourceUrl("http://127.0.0.1:8080/feed.xml")).toThrow(ValidationError);
    expect(() => assertSafeSourceUrl("http://169.254.169.254/latest")).toThrow(ValidationError);
    expect(() => assertSafeSourceUrl("file:///etc/passwd")).toThrow(ValidationError);
  });

  it("canonicalizes URLs and produces consistent content hashes", () => {
    const a = canonicalizeUrl("https://WWW.Example.com/news/story/?utm_source=x&id=42#top");
    const b = canonicalizeUrl("https://www.example.com/news/story?id=42");
    expect(a).toBe("https://www.example.com/news/story?id=42");
    expect(a).toBe(b);

    const item = normalizeFetchedItem("src-1", {
      externalId: "ext-1",
      originalUrl: "https://example.com/arsenal-update?utm_medium=rss",
      title: "Arsenal confirm squad update",
      description: "<p>Full details &amp; updates ahead of weekend fixture.</p>",
      author: "Staff",
      leadImageUrl: null,
      publishedAt: new Date("2026-12-01T12:00:00Z"),
      metadata: {},
    });
    expect(item.canonicalUrl).toBe("https://example.com/arsenal-update");
    expect(item.permittedExcerpt).toBe("Full details & updates ahead of weekend fixture.");
    expect(item.contentHash).toHaveLength(64);
    expect(item.normalizedContentHash).toHaveLength(64);
  });
});

describe("RSS and Atom parsing", () => {
  it("parses RSS 2.0 feeds and extracts UTC dates", () => {
    const rss = `<?xml version="1.0" encoding="UTF-8" ?>
      <rss version="2.0">
        <channel>
          <title>Football Feed</title>
          <item>
            <title>Chelsea complete defender deal</title>
            <link>https://example.com/chelsea-deal?utm_source=rss</link>
            <guid>item-101</guid>
            <pubDate>Tue, 01 Dec 2026 14:30:00 GMT</pubDate>
            <description><![CDATA[<p>Official club confirmation released today.</p>]]></description>
          </item>
        </channel>
      </rss>`;

    const items = parseFeedXml(rss, "https://example.com");
    expect(items).toHaveLength(1);
    expect(items[0]?.externalId).toBe("item-101");
    expect(items[0]?.publishedAt?.toISOString()).toBe("2026-12-01T14:30:00.000Z");
    expect(items[0]?.description).toBe("Official club confirmation released today.");
  });

  it("handles HTTP 304 Not Modified via RssSourceProvider", async () => {
    const mockFetch = (async () =>
      new Response(null, { status: 304, headers: { etag: '"v2"' } })) as unknown as typeof fetch;

    const provider = new RssSourceProvider(mockFetch);
    const result = await provider.fetchItems({
      id: "src-1",
      name: "Test Feed",
      baseUrl: "https://example.com",
      sourceType: "rss",
      endpointUrl: "https://example.com/rss.xml",
      reliabilityLevel: "high",
      licenseType: "public_rss",
      etag: '"v1"',
    });

    expect(result.notModified).toBe(true);
    expect(result.items).toHaveLength(0);
    expect(result.etag).toBe('"v2"');
  });
});
