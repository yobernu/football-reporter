import { ExternalLink, Info, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleList } from "@/components/news/article-card";
import { ArticleImage, ImageCredit } from "@/components/news/article-image";
import { ConfirmationBadge, CorrectedBadge } from "@/components/news/confirmation-badge";
import { Container, Section, SectionHeader } from "@/components/news/primitives";
import { ArticleStructuredData, BreadcrumbStructuredData } from "@/components/seo/structured-data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { fetchArticle, fetchRelatedArticles } from "@/features/public/api";
import {
  categoryName,
  confirmationLabel,
  formatPublishedAt,
  toParagraphs,
  transferStageLabel,
} from "@/features/public/formatting";

// Rendering is incremental: each fetch in `features/public/api.ts` declares its own window and
// cache tags, and `POST /api/revalidate` purges them the moment an article changes.

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const detail = await fetchArticle(slug);

  if (!detail) {
    return { title: "Article not found" };
  }

  const publishedAt = detail.article.publishedAt ?? undefined;

  return {
    title: detail.article.title,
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
    <article>
      <ArticleStructuredData detail={detail} />
      <BreadcrumbStructuredData
        trail={[
          { name: "Home", path: "/" },
          {
            name: categoryName(article.primaryCategory),
            path: `/category/${article.primaryCategory}`,
          },
          { name: article.title, path: `/articles/${article.slug}` },
        ]}
      />
      <Container width="prose" className="px-0">
        <nav
          className="text-muted-foreground mb-6 flex items-center gap-2 font-mono text-[0.7rem]"
          aria-label="Breadcrumb"
        >
          <Link href="/" className="hover:text-foreground transition-colors">
            Home
          </Link>
          <span aria-hidden>/</span>
          <Link
            href={`/category/${article.primaryCategory}`}
            className="text-primary hover:underline"
          >
            {categoryName(article.primaryCategory).toUpperCase()}
          </Link>
        </nav>

        <header className="space-y-5">
          <h1 className="text-3xl leading-[1.14] font-semibold sm:text-[2.75rem]">
            {article.title}
          </h1>

          <p className="text-muted-foreground text-lg leading-relaxed">{article.summary}</p>

          <div className="flex flex-wrap items-center gap-3">
            <ConfirmationBadge status={article.confirmationStatus} />
            {stage ? <Badge variant="secondary">{stage}</Badge> : null}
            {article.isCorrected ? <CorrectedBadge /> : null}
            <Separator orientation="vertical" className="h-4" />
            <time className="text-muted-foreground font-mono text-[0.7rem]">
              {formatPublishedAt(article.publishedAt)} UTC
            </time>
          </div>
        </header>

        {article.leadImageUrl ? (
          <figure className="mt-8">
            <div className="aspect-[2/1] w-full overflow-hidden rounded-lg border">
              <ArticleImage article={article} sizes="(min-width: 768px) 720px, 100vw" priority />
            </div>
            <ImageCredit article={article} />
          </figure>
        ) : null}

        {/* The confirmation level is restated in words, so it cannot be missed. */}
        <Card className="bg-accent/50 border-primary/20 mt-8 flex-row gap-3 p-4">
          <Info aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
          <p className="text-sm leading-relaxed">
            <strong className="font-semibold">{confirmation.label}.</strong>{" "}
            <span className="text-muted-foreground">{confirmation.note}</span>
          </p>
        </Card>

        {corrections.length > 0 ? (
          <Card className="border-warning/30 bg-warning/8 mt-4 p-4" aria-label="Corrections">
            <p className="eyebrow text-warning">Correction notice</p>
            <ul className="mt-2 space-y-2">
              {corrections.map((correction, index) => (
                <li
                  key={`${correction.correctedAt ?? "correction"}-${index}`}
                  className="text-sm leading-relaxed"
                >
                  {correction.reason ?? "This article was corrected."}
                  {correction.correctedAt ? (
                    <span className="text-muted-foreground ml-1.5 font-mono text-[0.7rem]">
                      {formatPublishedAt(correction.correctedAt)} UTC
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        <div className="mt-10 space-y-6 text-[1.0625rem] leading-[1.75] text-foreground/90">
          {paragraphs.map((paragraph, index) => (
            <p key={`paragraph-${index}`}>{paragraph}</p>
          ))}
        </div>

        {teams.length > 0 ? (
          <div className="mt-10 flex flex-wrap items-center gap-2">
            <span className="eyebrow eyebrow-muted mr-1">Clubs</span>
            {teams.map((team) => (
              <Button key={team.slug} variant="outline" size="sm" asChild>
                <Link href={`/clubs/${team.slug}`}>{team.name}</Link>
              </Button>
            ))}
          </div>
        ) : null}
      </Container>

      <Container width="prose" className="px-0">
        <Separator className="my-12" />

        <section className="space-y-4">
          <SectionHeader
            index={1}
            eyebrow="Sources"
            title="Where this"
            accent="came from"
            className="mb-4"
          />

          {sources.length > 0 ? (
            <ul className="space-y-2.5">
              {sources.map((source) => (
                <li key={source.originalUrl}>
                  <Card className="group p-4 transition-colors hover:border-primary/40">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <p className="eyebrow">{source.sourceName}</p>
                        <a
                          href={source.originalUrl}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="group-hover:text-primary block text-sm font-medium transition-colors"
                        >
                          {source.originalTitle}
                        </a>
                        {source.attributionText ? (
                          <p className="text-muted-foreground text-xs">{source.attributionText}</p>
                        ) : null}
                      </div>
                      <ExternalLink
                        aria-hidden
                        className="text-muted-foreground mt-0.5 size-3.5 shrink-0"
                      />
                    </div>
                    {source.publishedAt ? (
                      <p className="text-muted-foreground mt-2 font-mono text-[0.65rem]">
                        {formatPublishedAt(source.publishedAt)} UTC
                      </p>
                    ) : null}
                  </Card>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">No sources listed.</p>
          )}
        </section>

        <Card className="panel-ink mt-6 flex-row gap-3 border-transparent p-5">
          <Sparkles aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
          <div className="space-y-1.5">
            <p className="eyebrow">How this article was produced</p>
            <p className="text-sm leading-relaxed opacity-80">{aiDisclosure}</p>
          </div>
        </Card>
      </Container>

      <RelatedArticles slug={article.slug} />
    </article>
  );
}

async function RelatedArticles({ slug }: { slug: string }) {
  const { articles } = await fetchRelatedArticles(slug);

  if (articles.length === 0) {
    return null;
  }

  return (
    <Container width="prose" className="px-0">
      <Section className="mt-14">
        <SectionHeader index={2} eyebrow="Related" title="More on" accent="this story" />
        <ArticleList articles={articles} numbered emptyMessage="" />
      </Section>
    </Container>
  );
}
