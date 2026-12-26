import { describe, expect, it } from "vitest";
import { normalizeFetchedItem } from "../src/normalize";
import { containsMarkup, sanitizeFeedText } from "../src/sanitize";

describe("sanitizeFeedText", () => {
  it("returns plain text unchanged apart from whitespace", () => {
    expect(sanitizeFeedText("  Arsenal confirm the signing  ")).toBe("Arsenal confirm the signing");
  });

  it("removes formatting tags but keeps their text", () => {
    expect(sanitizeFeedText("Arsenal <b>confirm</b> the <i>signing</i>")).toBe(
      "Arsenal confirm the signing",
    );
  });

  it("removes script elements together with their contents", () => {
    expect(sanitizeFeedText('Before<script>alert("x")</script>After')).toBe("Before After");
    expect(sanitizeFeedText("<style>body{color:red}</style>Headline")).toBe("Headline");
  });

  it("removes an unterminated script element at the end of a truncated value", () => {
    expect(sanitizeFeedText("Headline<script>fetch('https://evil.example.com')")).toBe("Headline");
  });

  it("removes event-handler attributes along with the tag that carried them", () => {
    const result = sanitizeFeedText('<img src=x onerror="alert(1)">Caption');
    expect(result).toBe("Caption");
    expect(result).not.toContain("onerror");
  });

  it("does not let an encoded tag survive as markup", () => {
    const result = sanitizeFeedText("&lt;script&gt;alert(1)&lt;/script&gt;Headline");
    expect(result).not.toContain("<");
    expect(result).not.toContain("script");
  });

  it("decodes ordinary entities to their characters", () => {
    expect(sanitizeFeedText("Spurs &amp; Arsenal &ndash; the &quot;north London derby&quot;")).toBe(
      'Spurs & Arsenal – the "north London derby"',
    );
    expect(sanitizeFeedText("Caf&#233; chat")).toBe("Café chat");
    expect(sanitizeFeedText("Caf&#xe9; chat")).toBe("Café chat");
  });

  it("drops unknown entities rather than leaving them in the text", () => {
    expect(sanitizeFeedText("Arsenal &notarealentity; news")).toBe("Arsenal news");
  });

  it("rejects out-of-range and surrogate code points", () => {
    expect(sanitizeFeedText("a&#xD800;b")).toBe("ab");
    expect(sanitizeFeedText("a&#99999999;b")).toBe("ab");
  });

  it("keeps words apart when block elements are removed", () => {
    expect(sanitizeFeedText("<p>First line</p><p>Second line</p>")).toBe("First line Second line");
    expect(sanitizeFeedText("One<br>Two")).toBe("One Two");
  });

  it("strips control characters", () => {
    expect(sanitizeFeedText("Head\u0000line\u0007here")).toBe("Head line here");
  });

  it("handles empty and missing values", () => {
    expect(sanitizeFeedText(null)).toBe("");
    expect(sanitizeFeedText(undefined)).toBe("");
    expect(sanitizeFeedText("   ")).toBe("");
  });
});

describe("containsMarkup", () => {
  it("detects tags and ignores plain comparisons", () => {
    expect(containsMarkup("<p>text</p>")).toBe(true);
    expect(containsMarkup("<!-- comment -->")).toBe(true);
    expect(containsMarkup("3 < 5 and 7 > 2")).toBe(false);
    expect(containsMarkup(null)).toBe(false);
  });
});

describe("normalizeFetchedItem sanitization", () => {
  it("stores only sanitized text", () => {
    const normalized = normalizeFetchedItem("00000000-0000-0000-0000-000000000000", {
      externalId: null,
      originalUrl: "https://example.com/story?utm_source=feed",
      title: "Arsenal <b>confirm</b> signing<script>alert(1)</script>",
      description: '<p>The club announced it.</p><img src=x onerror="alert(1)">',
      author: "<a href='https://example.com'>Jane Doe</a>",
      leadImageUrl: null,
      publishedAt: null,
      metadata: {},
    });

    expect(normalized.originalTitle).toBe("Arsenal confirm signing");
    expect(normalized.permittedExcerpt).toBe("The club announced it.");
    expect(normalized.author).toBe("Jane Doe");
    expect(normalized.description).not.toContain("<");
  });

  it("falls back to the title when the description is only markup", () => {
    const normalized = normalizeFetchedItem("00000000-0000-0000-0000-000000000000", {
      externalId: null,
      originalUrl: "https://example.com/story",
      title: "Arsenal confirm the signing",
      description: "<script>alert(1)</script>",
      author: null,
      leadImageUrl: null,
      publishedAt: null,
      metadata: {},
    });

    expect(normalized.permittedExcerpt).toBe("Arsenal confirm the signing");
    expect(normalized.description).toBeNull();
  });
});
