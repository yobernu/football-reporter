import { APP_NAME } from "@football-reporter/core";

/**
 * Absolute site identity, used for canonical URLs, Open Graph, feeds and structured data.
 *
 * Everything here has to be absolute: a relative canonical or a relative `url` in JSON-LD is
 * either ignored or resolved against the wrong origin by the crawlers that read them.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:31302").replace(
  /\/+$/,
  "",
);

export const SITE_NAME = APP_NAME;

export const SITE_DESCRIPTION =
  "Automated football newsroom covering the Premier League Big Six and major global football, with every claim attributed to its original source.";

export function absoluteUrl(path: string): string {
  return path.startsWith("http") ? path : `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
