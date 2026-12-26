import { tagsForArticle, type ArticleCacheSubject } from "@football-reporter/core";
import { eq, reports, storyEntities, teams, and, type Database } from "@football-reporter/database";

/**
 * Tells the web app to drop its cached copies of an article.
 *
 * Deliberately best-effort and never throwing: a publish that has already committed must not be
 * reported as failed because a cache purge did not land. The page's own revalidate window is
 * the backstop, so the worst case of a failed call is a reader seeing the previous version for
 * up to a few minutes, not a lost article.
 */

export interface RevalidateDeps {
  siteUrl?: string | undefined;
  secret?: string | undefined;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface RevalidateResult {
  attempted: boolean;
  ok: boolean;
  tags: string[];
  reason?: string;
}

/** Collects the tags that cover one report: its slug, its category and each club in its story. */
export async function cacheSubjectForReport(
  db: Database,
  reportId: string,
): Promise<ArticleCacheSubject | null> {
  const [report] = await db
    .select({
      slug: reports.slug,
      category: reports.primaryCategory,
      storyId: reports.storyId,
    })
    .from(reports)
    .where(eq(reports.id, reportId))
    .limit(1);

  if (!report) {
    return null;
  }

  const teamRows = await db
    .select({ slug: teams.slug })
    .from(storyEntities)
    .innerJoin(teams, eq(storyEntities.entityId, teams.id))
    .where(and(eq(storyEntities.storyId, report.storyId), eq(storyEntities.entityType, "team")));

  return {
    slug: report.slug,
    category: report.category,
    teamSlugs: teamRows.map((row) => row.slug),
  };
}

export async function revalidateArticle(
  subject: ArticleCacheSubject,
  deps: RevalidateDeps = {},
): Promise<RevalidateResult> {
  const siteUrl = (deps.siteUrl ?? process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  const secret = (deps.secret ?? process.env.REVALIDATE_SECRET ?? "").trim();
  const tags = tagsForArticle(subject);

  // Not configured is a normal state, not an error: a deployment without the web app in front
  // of it has nothing to purge.
  if (!siteUrl || !secret) {
    return { attempted: false, ok: false, tags, reason: "Revalidation is not configured" };
  }

  const fetchFn = deps.fetchFn ?? fetch;

  try {
    const response = await fetchFn(new URL("/api/revalidate", siteUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-revalidate-secret": secret,
      },
      body: JSON.stringify({ tags }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? 5_000),
    });

    if (!response.ok) {
      return { attempted: true, ok: false, tags, reason: `HTTP ${response.status}` };
    }
    return { attempted: true, ok: true, tags };
  } catch (error) {
    return {
      attempted: true,
      ok: false,
      tags,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Looks the report up and purges it. Never throws, for a specific reason: callers run this
 * *after* their transaction has committed, and `publish-report.ts` runs it inside a try block
 * whose catch marks the publication FAILED. A database hiccup while reading the slug would
 * otherwise flip an article that is already live into a failed state.
 */
export async function revalidateReport(
  db: Database,
  reportId: string,
  deps: RevalidateDeps = {},
): Promise<RevalidateResult> {
  let subject: ArticleCacheSubject | null;
  try {
    subject = await cacheSubjectForReport(db, reportId);
  } catch (error) {
    return {
      attempted: false,
      ok: false,
      tags: [],
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  if (!subject) {
    return { attempted: false, ok: false, tags: [], reason: "Report not found" };
  }

  const result = await revalidateArticle(subject, deps);
  if (result.attempted && !result.ok) {
    console.warn(
      JSON.stringify({
        level: "warn",
        service: "worker",
        job: "site.revalidate",
        reportId,
        reason: result.reason,
        msg: "Cache purge failed; the page's revalidate window will cover it",
      }),
    );
  }
  return result;
}
