import { revalidateTag } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";

/**
 * On-demand cache invalidation, called by the worker after an article is published, updated or
 * corrected.
 *
 * A correction in particular must reach readers now, not at the end of the article's
 * five-minute window: leaving a known-wrong sentence up because a cache has not expired is the
 * one staleness this site cannot accept.
 *
 * Guarded by a shared secret rather than the admin session, because the caller is the worker,
 * which has no session. Without `REVALIDATE_SECRET` set the route refuses everything — an
 * unauthenticated purge endpoint is a free way to strip a site's cache.
 */

const MAX_TAGS = 64;

function unauthorized(): NextResponse {
  // Deliberately the same answer whether the secret is unset, missing or wrong: the response
  // should not tell a prober which of those it is.
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/** Constant-time-ish comparison, so a wrong secret leaks nothing through timing. */
function secretMatches(provided: string, expected: string): boolean {
  if (provided.length !== expected.length) {
    return false;
  }
  let mismatch = 0;
  for (let index = 0; index < provided.length; index += 1) {
    mismatch |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return mismatch === 0;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const expected = process.env.REVALIDATE_SECRET;
  if (!expected) {
    return unauthorized();
  }

  const provided = request.headers.get("x-revalidate-secret") ?? "";
  if (!secretMatches(provided, expected)) {
    return unauthorized();
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const tags = (payload as { tags?: unknown })?.tags;
  if (!Array.isArray(tags) || tags.length === 0) {
    return NextResponse.json({ error: "tags must be a non-empty array" }, { status: 400 });
  }

  const unique = [
    ...new Set(
      tags
        .filter((tag): tag is string => typeof tag === "string")
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0 && tag.length <= 200),
    ),
  ].slice(0, MAX_TAGS);

  for (const tag of unique) {
    // `expire: 0` rather than a named cacheLife profile: the point of this endpoint is that the
    // change is already live and the cached copy is wrong now, not at the end of some window.
    revalidateTag(tag, { expire: 0 });
  }

  return NextResponse.json({ revalidated: unique });
}
