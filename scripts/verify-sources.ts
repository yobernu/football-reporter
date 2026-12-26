/**
 * Pre-deploy check: does every catalogued feed still serve a parseable feed to *our* collector?
 *
 * Deliberately not in CI — CI has no route to news sites, and a publisher outage is not a reason
 * to fail a build. Run it by hand before a deploy, and whenever the newsroom goes quiet:
 *
 *   bun scripts/verify-sources.ts
 *
 * It sends the same User-Agent and Accept headers the collector sends, because several
 * publishers answer a declared bot differently from a browser. A feed that returns HTML here is
 * one whose operator does not want automated access; drop it from the catalog rather than
 * disguising the collector.
 *
 * Read-only: it fetches feeds and touches neither the database nor the catalog.
 */
import { SOURCE_CATALOG } from "../packages/database/src/source-catalog";
import { parseFeedXml } from "../packages/news-sources/src/rss-provider";
import { COLLECTOR_ACCEPT_HEADER, collectorUserAgent } from "../packages/news-sources/src/types";

const TIMEOUT_MS = 20_000;

interface Outcome {
  name: string;
  url: string;
  ok: boolean;
  detail: string;
}

async function check(source: (typeof SOURCE_CATALOG)[number]): Promise<Outcome> {
  const base = { name: source.name, url: source.endpointUrl };
  try {
    const response = await fetch(source.endpointUrl, {
      headers: { Accept: COLLECTOR_ACCEPT_HEADER, "User-Agent": collectorUserAgent() },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
      return { ...base, ok: false, detail: `HTTP ${response.status}` };
    }

    const body = await response.text();
    const items = parseFeedXml(body, source.baseUrl);

    if (items.length === 0) {
      const looksLikeHtml = /^\s*<!doctype html|<html[\s>]/i.test(body);
      return {
        ...base,
        ok: false,
        detail: looksLikeHtml
          ? "served HTML, not a feed — the publisher is filtering automated clients"
          : "parsed as a feed but contained no items",
      };
    }

    const dated = items.filter((item) => item.publishedAt !== null).length;
    const detail = `${items.length} items, ${dated} with parseable dates`;
    // A feed whose dates never parse breaks recency scoring and story windowing downstream.
    return { ...base, ok: dated > 0, detail: dated > 0 ? detail : `${detail} — dates unusable` };
  } catch (error) {
    return { ...base, ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

// Sequentially, with a pause between requests. Firing the whole catalog at once makes one
// publisher serve eleven simultaneous requests and time some out — which says nothing about
// whether the feed is healthy, and is not how the scheduler collects.
const results: Outcome[] = [];
for (const source of SOURCE_CATALOG) {
  results.push(await check(source));
  await new Promise((resolve) => setTimeout(resolve, 300));
}

for (const result of results) {
  console.info(`${result.ok ? "ok  " : "FAIL"}  ${result.name.padEnd(42)} ${result.detail}`);
  if (!result.ok) {
    console.info(`      ${result.url}`);
  }
}

const failed = results.filter((result) => !result.ok);
console.info(`\n${results.length - failed.length}/${results.length} sources healthy`);

if (failed.length > 0) {
  process.exit(1);
}
