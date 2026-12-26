import { describe, expect, it } from "vitest";
import { parseFeedXml } from "../src";

const BASE = "https://feeds.example.com/football";

function rss(itemBody: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Example Football</title>
    <item>
      <title>Arsenal name an unchanged side</title>
      <link>https://example.com/arsenal-unchanged</link>
      <guid>arsenal-unchanged</guid>
      ${itemBody}
    </item>
  </channel>
</rss>`;
}

function atom(entryBody: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <entry>
    <title>Chelsea confirm a contract extension</title>
    <link rel="alternate" href="https://example.com/chelsea-extension"/>
    <id>chelsea-extension</id>
    ${entryBody}
  </entry>
</feed>`;
}

describe("lead image extraction", () => {
  it("reads an RSS enclosure", () => {
    const [item] = parseFeedXml(
      rss('<enclosure url="https://img.example.com/a.jpg" type="image/jpeg" length="1024"/>'),
      BASE,
    );
    expect(item?.leadImageUrl).toBe("https://img.example.com/a.jpg");
    expect(item?.metadata.images).toEqual(["https://img.example.com/a.jpg"]);
  });

  it("reads media:content and media:thumbnail, keeping feed order", () => {
    const [item] = parseFeedXml(
      rss(
        '<media:thumbnail url="https://img.example.com/thumb.jpg" width="150"/>' +
          '<media:content url="https://img.example.com/full.jpg" medium="image" width="976"/>',
      ),
      BASE,
    );
    // media:content is collected before media:thumbnail, so the full-size image leads.
    expect(item?.leadImageUrl).toBe("https://img.example.com/full.jpg");
    expect(item?.metadata.images).toEqual([
      "https://img.example.com/full.jpg",
      "https://img.example.com/thumb.jpg",
    ]);
  });

  it("looks inside a media:group", () => {
    const [item] = parseFeedXml(
      rss(
        "<media:group>" +
          '<media:content url="https://img.example.com/grouped.png" type="image/png"/>' +
          "</media:group>",
      ),
      BASE,
    );
    expect(item?.leadImageUrl).toBe("https://img.example.com/grouped.png");
  });

  it("reads an Atom enclosure link without mistaking the alternate link for an image", () => {
    const [item] = parseFeedXml(
      atom('<link rel="enclosure" type="image/webp" href="https://img.example.com/c.webp"/>'),
      BASE,
    );
    expect(item?.leadImageUrl).toBe("https://img.example.com/c.webp");
    expect(item?.originalUrl).toBe("https://example.com/chelsea-extension");
  });

  it("resolves a relative image URL against the feed base", () => {
    const [item] = parseFeedXml(rss('<enclosure url="/media/lead.jpg" type="image/jpeg"/>'), BASE);
    expect(item?.leadImageUrl).toBe("https://feeds.example.com/media/lead.jpg");
  });

  it("ignores a non-image enclosure", () => {
    const [item] = parseFeedXml(
      rss('<enclosure url="https://cdn.example.com/show.mp3" type="audio/mpeg" length="900"/>'),
      BASE,
    );
    expect(item?.leadImageUrl).toBeNull();
    expect(item?.metadata.images).toEqual([]);
  });

  it("infers an image from the URL when the feed gives no type", () => {
    const [item] = parseFeedXml(rss('<enclosure url="https://img.example.com/d.png"/>'), BASE);
    expect(item?.leadImageUrl).toBe("https://img.example.com/d.png");
  });

  it("drops an image on a private address but keeps the item", () => {
    const [item] = parseFeedXml(
      rss('<media:content url="http://169.254.169.254/latest/meta-data" medium="image"/>'),
      BASE,
    );
    expect(item?.title).toBe("Arsenal name an unchanged side");
    expect(item?.leadImageUrl).toBeNull();
  });

  it("drops a non-http image scheme", () => {
    const [item] = parseFeedXml(
      rss('<media:content url="file:///etc/passwd.png" medium="image"/>'),
      BASE,
    );
    expect(item?.leadImageUrl).toBeNull();
  });

  it("de-duplicates an image repeated across nodes", () => {
    const [item] = parseFeedXml(
      rss(
        '<enclosure url="https://img.example.com/same.jpg" type="image/jpeg"/>' +
          '<media:thumbnail url="https://img.example.com/same.jpg"/>',
      ),
      BASE,
    );
    expect(item?.metadata.images).toEqual(["https://img.example.com/same.jpg"]);
  });

  it("leaves an imageless item alone", () => {
    const [item] = parseFeedXml(rss("<description>No picture here.</description>"), BASE);
    expect(item?.leadImageUrl).toBeNull();
    expect(item?.metadata.images).toEqual([]);
  });
});
