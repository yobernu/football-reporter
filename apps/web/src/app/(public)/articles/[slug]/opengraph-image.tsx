import { ImageResponse } from "next/og";
import { fetchArticle } from "@/features/public/api";
import { categoryName } from "@/features/public/formatting";
import { SITE_NAME } from "@/features/public/site";

/**
 * The social card for an article.
 *
 * Rendered rather than composited from the lead image on purpose: the lead image is often a
 * club badge or category art, which reads as nothing at thumbnail size in a timeline, and a
 * licensed publisher photograph is licensed for our page, not for redistribution as our social
 * card. A headline on our own background says more and claims less.
 */

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Article headline card";

interface Props {
  params: { slug: string };
}

export default async function OpengraphImage({ params }: Props) {
  const detail = await fetchArticle(params.slug);
  const title = detail?.article.title ?? SITE_NAME;
  const section = detail ? categoryName(detail.article.primaryCategory) : "Football news";

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px",
        background: "linear-gradient(135deg, #0b1220 0%, #16233c 100%)",
        color: "#f8fafc",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          fontSize: 26,
          letterSpacing: 6,
          textTransform: "uppercase",
          color: "#7dd3fc",
        }}
      >
        {section}
      </div>

      <div
        style={{
          display: "flex",
          fontSize: title.length > 90 ? 54 : 66,
          lineHeight: 1.15,
          fontWeight: 700,
          maxWidth: 1000,
        }}
      >
        {title}
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 26,
          color: "#94a3b8",
        }}
      >
        <span>{SITE_NAME}</span>
        <span>Every claim attributed to its source</span>
      </div>
    </div>,
    size,
  );
}
