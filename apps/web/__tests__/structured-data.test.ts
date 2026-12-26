import { describe, expect, it } from "vitest";
import {
  buildBreadcrumbJsonLd,
  buildNewsArticleJsonLd,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  serializeJsonLd,
} from "@/features/public/structured-data";
import type { ArticleDetailResponse } from "@/features/public/types";

const DETAIL: ArticleDetailResponse = {
  article: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Arsenal confirm a defender signing",
    slug: "arsenal-confirm-a-defender-signing",
    summary: "The club announced the move on Tuesday.",
    body: "Paragraph one.\n\nParagraph two.",
    primaryCategory: "transfers",
    reportType: "transfer_update",
    confirmationStatus: "official",
    isCorrected: false,
    generatedBy: "ai",
    leadImageUrl: "/badges/arsenal.svg",
    leadImageCredit: null,
    leadImageSourceUrl: null,
    publishedAt: "2026-12-22T10:00:00.000Z",
    updatedAt: "2026-12-22T14:30:00.000Z",
    promptVersion: "v1",
    modelName: "gemini-2.0-flash",
    storyId: "22222222-2222-4222-8222-222222222222",
    storyTransferStage: "completed",
  },
  sources: [
    {
      sourceName: "Example Broadsheet",
      sourceUrl: "https://example.com",
      originalTitle: "Arsenal agree terms with the defender",
      originalUrl: "https://example.com/arsenal-defender",
      publishedAt: "2026-12-22T08:15:00.000Z",
      attributionText: "Reported by Example Broadsheet",
    },
  ],
  corrections: [],
  teams: [{ name: "Arsenal", slug: "arsenal", shortName: "ARS" }],
  aiDisclosure: "Drafted with AI assistance and reviewed before publication.",
};

describe("NewsArticle JSON-LD", () => {
  const data = buildNewsArticleJsonLd(DETAIL);

  it("declares a NewsArticle with absolute URLs", () => {
    expect(data["@type"]).toBe("NewsArticle");
    expect(String(data.url)).toMatch(
      /^https?:\/\/.+\/articles\/arsenal-confirm-a-defender-signing$/,
    );
    expect(String((data.image as string[])[0])).toMatch(/^https?:\/\/.+\/badges\/arsenal\.svg$/);
  });

  it("carries both publication and modification times", () => {
    expect(data.datePublished).toBe("2026-12-22T10:00:00.000Z");
    // Meaningful now that a published story is updated in place rather than duplicated.
    expect(data.dateModified).toBe("2026-12-22T14:30:00.000Z");
  });

  it("publishes the sources it rests on as machine-readable citations", () => {
    const citations = data.citation as Array<Record<string, unknown>>;
    expect(citations).toHaveLength(1);
    expect(citations[0]?.url).toBe("https://example.com/arsenal-defender");
    expect((citations[0] as { publisher: { name: string } }).publisher.name).toBe(
      "Example Broadsheet",
    );
  });

  it("discloses nothing internal", () => {
    // Internal evidence notes, draft state and story ids must never reach a crawler.
    const serialized = JSON.stringify(data);
    for (const leak of [
      DETAIL.article.storyId,
      DETAIL.article.id,
      "evidence",
      "DRAFT",
      "editorialStatus",
      "promptVersion",
      "gemini",
    ]) {
      expect(serialized).not.toContain(leak);
    }
  });

  it("omits optional blocks rather than emitting empty ones", () => {
    const bare = buildNewsArticleJsonLd({
      ...DETAIL,
      article: { ...DETAIL.article, leadImageUrl: null, publishedAt: null, updatedAt: null },
      sources: [],
      teams: [],
    });

    expect(bare).not.toHaveProperty("citation");
    expect(bare).not.toHaveProperty("about");
    expect(bare).not.toHaveProperty("image");
    expect(bare).not.toHaveProperty("datePublished");
    expect(bare).not.toHaveProperty("dateModified");
  });
});

describe("site-level JSON-LD", () => {
  it("parses as valid JSON once serialized", () => {
    for (const data of [buildWebSiteJsonLd(), buildOrganizationJsonLd()]) {
      const parsed = JSON.parse(serializeJsonLd(data).replace(/\\u003c/g, "<"));
      expect(parsed["@context"]).toBe("https://schema.org");
    }
  });

  it("points its search action at the public search page", () => {
    const action = buildWebSiteJsonLd().potentialAction as { target: { urlTemplate: string } };
    expect(action.target.urlTemplate).toMatch(/\/search\?q=\{search_term_string\}$/);
  });
});

describe("breadcrumbs", () => {
  it("numbers the trail from one and makes each item absolute", () => {
    const data = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Transfers", path: "/category/transfers" },
    ]);

    const items = data.itemListElement as Array<Record<string, unknown>>;
    expect(items.map((item) => item.position)).toEqual([1, 2]);
    expect(String(items[1]?.item)).toMatch(/^https?:\/\/.+\/category\/transfers$/);
  });
});

describe("JSON-LD serialization", () => {
  it("escapes a headline that tries to close the script tag", () => {
    const serialized = serializeJsonLd(
      buildNewsArticleJsonLd({
        ...DETAIL,
        article: { ...DETAIL.article, title: "Arsenal </script><script>alert(1)</script>" },
      }),
    );

    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script");
    // Still valid JSON once the escape is read back.
    expect(() => JSON.parse(serialized.replace(/\\u003c/g, "<"))).not.toThrow();
  });
});
