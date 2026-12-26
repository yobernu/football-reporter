import {
  buildBreadcrumbJsonLd,
  buildNewsArticleJsonLd,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  serializeJsonLd,
  type Crumb,
} from "@/features/public/structured-data";
import type { ArticleDetailResponse } from "@/features/public/types";

/** Renders the JSON-LD payloads built in `features/public/structured-data.ts`. */
function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}

/** Site-level identity, emitted once in the public layout. */
export function SiteStructuredData() {
  return (
    <>
      <JsonLd data={buildWebSiteJsonLd()} />
      <JsonLd data={buildOrganizationJsonLd()} />
    </>
  );
}

export function ArticleStructuredData({ detail }: { detail: ArticleDetailResponse }) {
  return <JsonLd data={buildNewsArticleJsonLd(detail)} />;
}

export function BreadcrumbStructuredData({ trail }: { trail: readonly Crumb[] }) {
  return <JsonLd data={buildBreadcrumbJsonLd(trail)} />;
}

export type { Crumb };
