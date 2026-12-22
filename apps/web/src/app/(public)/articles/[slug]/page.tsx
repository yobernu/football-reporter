import { APP_NAME } from "@football-reporter/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchArticle, fetchRelatedArticles } from "../../../../features/public/api";
import {
  ArticleCard,
  ConfirmationBadge,
  CorrectedBadge,
  SectionHeading,
} from "../../../../features/public/components";
import {
  categoryName,
  confirmationLabel,
  formatPublishedAt,
  toParagraphs,
  transferStageLabel,
} from "../../../../features/public/formatting";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const detail = await fetchArticle(slug);

  if (!detail) {
    return { title: `Article not found — ${APP_NAME}` };
  }

  const publishedAt = detail.article.publishedAt ?? undefined;

  return {
    title: `${detail.article.title} — ${APP_NAME}`,
    description: detail.article.summary,
    openGraph: {
      type: "article",
      title: detail.article.title,
      description: detail.article.summary,
      publishedTime: publishedAt,
      modifiedTime: detail.article.updatedAt ?? publishedAt,
    },
    alternates: { canonical: `/articles/${detail.article.slug}` },
  };
}

export default async function ArticlePage({ params }: PageProps) {
  const { slug } = await params;
  const detail = await fetchArticle(slug);

  if (!detail) {
    notFound();
  }

  const { article, sources, corrections, teams, aiDisclosure } = detail;
  const confirmation = confirmationLabel(article.confirmationStatus);
  const stage = transferStageLabel(article.storyTransferStage);
  const paragraphs = toParagraphs(article.body);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <article className="min-w-0">
        <nav className="text-xs text-zinc-500" aria-label="Breadcrumb">
          <Link href="/" className="hover:underline">
            Home
          </Link>
          <span className="mx-1.5">/</span>
          <Link href={`/category/${article.primaryCategory}`} className="hover:underline">
            {categoryName(article.primaryCategory)}
          </Link>
        </nav>

        <header className="mt-3 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <ConfirmationBadge status={article.confirmationStatus} size="md" />
            {stage ? (
              <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                {stage}
              </span>
            ) : null}
            {article.isCorrected ? <CorrectedBadge /> : null}
          </div>

          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{article.title}</h1>
          <p className="text-lg text-zinc-600 dark:text-zinc-400">{article.summary}</p>

          <p className="text-xs text-zinc-500">
            Published {formatPublishedAt(article.publishedAt)} UTC
          </p>

          <p className="rounded-lg border-l-4 border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
            <strong className="font-semibold">{confirmation.label}.</strong> {confirmation.note}
          </p>
        </header>

        {corrections.length > 0 ? (
          <section
            className="mt-6 rounded-lg border border-violet-300 bg-violet-50 p-4 dark:border-violet-900 dark:bg-violet-950/40"
            aria-label="Corrections"
          >
            <h2 className="text-sm font-semibold text-violet-900 dark:text-violet-200">
              Correction notice
            </h2>
            <ul className="mt-2 space-y-2">
              {corrections.map((correction, index) => (
                <li
                  key={`${correction.correctedAt ?? "correction"}-${index}`}
                  className="text-sm text-violet-900 dark:text-violet-200"
                >
                  {correction.reason ?? "This article was corrected."}
                  {correction.correctedAt ? (
                    <span className="ml-1 text-xs opacity-80">
                      ({formatPublishedAt(correction.correctedAt)} UTC)
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="mt-8 space-y-5 text-base leading-relaxed text-zinc-800 dark:text-zinc-200">
          {paragraphs.map((paragraph, index) => (
            <p key={`paragraph-${index}`}>{paragraph}</p>
          ))}
        </div>

        <section className="mt-10 rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
            How this article was produced
          </h2>
          <p className="mt-2 text-zinc-700 dark:text-zinc-300">{aiDisclosure}</p>
        </section>
      </article>

      <aside className="space-y-8">
        <section className="space-y-2">
          <SectionHeading title="Sources" />
          {sources.length > 0 ? (
            <ul className="space-y-3">
              {sources.map((source) => (
                <li
                  key={source.originalUrl}
                  className="rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800"
                >
                  <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                    {source.sourceName}
                  </p>
                  <a
                    href={source.originalUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="mt-1 block font-medium hover:underline"
                  >
                    {source.originalTitle}
                  </a>
                  {source.attributionText ? (
                    <p className="mt-1 text-xs text-zinc-500">{source.attributionText}</p>
                  ) : null}
                  {source.publishedAt ? (
                    <p className="mt-1 text-xs text-zinc-500">
                      {formatPublishedAt(source.publishedAt)} UTC
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-3 text-sm text-zinc-500">No sources listed.</p>
          )}
        </section>

        {teams.length > 0 ? (
          <section className="space-y-2">
            <SectionHeading title="Clubs" />
            <div className="flex flex-wrap gap-2">
              {teams.map((team) => (
                <Link
                  key={team.slug}
                  href={`/clubs/${team.slug}`}
                  className="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  {team.name}
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <RelatedArticles slug={article.slug} />
      </aside>
    </div>
  );
}

async function RelatedArticles({ slug }: { slug: string }) {
  const { articles } = await fetchRelatedArticles(slug);

  if (articles.length === 0) {
    return null;
  }

  return (
    <section className="space-y-2">
      <SectionHeading title="Related" />
      <ul>
        {articles.map((article) => (
          <ArticleCard key={article.id} article={article} variant="compact" />
        ))}
      </ul>
    </section>
  );
}
