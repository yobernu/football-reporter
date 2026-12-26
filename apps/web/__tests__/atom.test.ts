import { describe, expect, it } from "vitest";
import { buildAtomFeed, ATOM_HEADERS } from "@/features/public/atom";
import type { ArticleSummary } from "@/features/public/types";

function article(overrides: Partial<ArticleSummary> = {}): ArticleSummary {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Arsenal confirm a defender signing",
    slug: "arsenal-confirm-a-defender-signing",
    summary: "The club announced the move on Tuesday.",
    primaryCategory: "transfers",
    reportType: "transfer_update",
    confirmationStatus: "official",
    isCorrected: false,
    generatedBy: "ai",
    leadImageUrl: "/badges/arsenal.svg",
    leadImageCredit: null,
    leadImageSourceUrl: null,
    publishedAt: "2026-12-22T10:00:00.000Z",
    storyId: "22222222-2222-4222-8222-222222222222",
    storyTransferStage: "completed",
    ...overrides,
  };
}

function feed(articles: ArticleSummary[]) {
  return buildAtomFeed({
    title: "Latest football news",
    path: "/articles",
    feedPath: "/feed.xml",
    articles,
  });
}

describe("Atom feed", () => {
  it("builds a well-formed feed with one entry per article", () => {
    const xml = feed([article(), article({ id: "b", slug: "second-story", title: "Second" })]);

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(xml.match(/<entry>/g)).toHaveLength(2);
    expect(xml).toContain("<title>Latest football news — AI Football Reporter</title>");
  });

  it("links each entry to its absolute article URL", () => {
    const xml = feed([article()]);
    expect(xml).toContain("/articles/arsenal-confirm-a-defender-signing");
    expect(xml).toMatch(/href="https?:\/\/[^"]+\/articles\//);
  });

  it("carries summaries only, never the article body", () => {
    // The attribution, the confirmation label and any correction notice live on our page.
    // A feed carrying the body would republish the claim without the caveats.
    const xml = feed([article()]);
    expect(xml).toContain('<summary type="text">The club announced the move on Tuesday.');
    expect(xml).not.toContain("<content");
  });

  it("escapes XML metacharacters in a headline", () => {
    const xml = feed([
      article({ title: 'Spurs & "the board" <react> to criticism', summary: "A & B" }),
    ]);

    expect(xml).toContain("Spurs &amp; &quot;the board&quot; &lt;react&gt; to criticism");
    expect(xml).not.toContain("<react>");
  });

  it("dates the feed from its newest article, not the clock", () => {
    // Using "now" would make every poll look like a change to a reader app.
    const xml = feed([
      article({ publishedAt: "2026-12-20T09:00:00.000Z" }),
      article({ id: "b", slug: "newer", publishedAt: "2026-12-22T18:30:00.000Z" }),
    ]);

    expect(xml).toContain("<updated>2026-12-22T18:30:00.000Z</updated>");
  });

  it("produces a valid empty feed rather than failing", () => {
    const xml = feed([]);
    expect(xml).toContain("<updated>1970-01-01T00:00:00.000Z</updated>");
    expect(xml).not.toContain("<entry>");
  });

  it("declares the Atom content type and a cacheable window", () => {
    expect(ATOM_HEADERS["Content-Type"]).toBe("application/atom+xml; charset=utf-8");
    expect(ATOM_HEADERS["Cache-Control"]).toMatch(/^public, s-maxage=\d+/);
  });
});
