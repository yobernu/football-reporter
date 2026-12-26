import { describe, expect, it } from "vitest";
import {
  CATEGORY_ARTWORK,
  FALLBACK_ARTWORK,
  selectLeadImage,
  teamBadgePath,
  type LeadImageCandidate,
} from "../src/imagery";

function candidate(overrides: Partial<LeadImageCandidate> = {}): LeadImageCandidate {
  return {
    imageUrl: "https://img.example.com/photo.jpg",
    imageUseAllowed: true,
    reliabilityLevel: "medium",
    sourceName: "Example Wire",
    originalUrl: "https://example.com/story",
    ...overrides,
  };
}

const FALLBACK = { category: "transfers", teams: [{ slug: "arsenal", logoUrl: null }] };

describe("lead image selection", () => {
  it("prefers a licensed publisher image and credits it", () => {
    const selection = selectLeadImage([candidate()], FALLBACK);

    expect(selection.origin).toBe("publisher");
    expect(selection.url).toBe("https://img.example.com/photo.jpg");
    expect(selection.credit).toBe("Photograph: Example Wire");
    expect(selection.sourceUrl).toBe("https://example.com/story");
  });

  it("never uses an image from a source that has not licensed it", () => {
    const selection = selectLeadImage([candidate({ imageUseAllowed: false })], FALLBACK);

    expect(selection.origin).toBe("badge");
    expect(selection.url).toBe(teamBadgePath("arsenal"));
    // Our own art carries no credit, and the page keys the credit line off this being null.
    expect(selection.credit).toBeNull();
    expect(selection.sourceUrl).toBeNull();
  });

  it("ignores a licensed source that supplied no image", () => {
    const selection = selectLeadImage([candidate({ imageUrl: null })], FALLBACK);
    expect(selection.origin).toBe("badge");
  });

  it("picks the most reliable licensed source", () => {
    const selection = selectLeadImage(
      [
        candidate({
          reliabilityLevel: "low",
          imageUrl: "https://img.example.com/low.jpg",
          sourceName: "Aggregator",
        }),
        candidate({
          reliabilityLevel: "official",
          imageUrl: "https://img.example.com/official.jpg",
          sourceName: "Arsenal FC",
        }),
        candidate({
          reliabilityLevel: "high",
          imageUrl: "https://img.example.com/high.jpg",
          sourceName: "Broadsheet",
        }),
      ],
      FALLBACK,
    );

    expect(selection.url).toBe("https://img.example.com/official.jpg");
    expect(selection.credit).toBe("Photograph: Arsenal FC");
  });

  it("uses a club's own logo over our generated badge when one is set", () => {
    const selection = selectLeadImage([], {
      category: "club-news",
      teams: [{ slug: "chelsea", logoUrl: "https://cdn.example.com/licensed-crest.png" }],
    });

    expect(selection.origin).toBe("badge");
    expect(selection.url).toBe("https://cdn.example.com/licensed-crest.png");
  });

  it("uses the first club listed, which is the most relevant one", () => {
    const selection = selectLeadImage([], {
      category: "match-reports",
      teams: [
        { slug: "liverpool", logoUrl: null },
        { slug: "manchester-city", logoUrl: null },
      ],
    });

    expect(selection.url).toBe(teamBadgePath("liverpool"));
  });

  it("falls back to category artwork when the story names no club", () => {
    const selection = selectLeadImage([], { category: "analysis" });

    expect(selection.origin).toBe("artwork");
    expect(selection.url).toBe(CATEGORY_ARTWORK.analysis);
  });

  it("falls back again for a category with no artwork mapped", () => {
    const selection = selectLeadImage([], { category: "not-a-real-category" });
    expect(selection.url).toBe(FALLBACK_ARTWORK);
  });

  it("always returns an image, so no card is ever blank", () => {
    for (const slug of Object.keys(CATEGORY_ARTWORK)) {
      expect(selectLeadImage([], { category: slug }).url).toBeTruthy();
    }
  });
});
