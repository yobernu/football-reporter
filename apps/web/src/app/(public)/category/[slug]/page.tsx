import { APP_NAME, EDITORIAL_CATEGORIES } from "@football-reporter/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { fetchCategoryArticles } from "../../../../features/public/api";
import { ArticleGrid, PaginationControls } from "../../../../features/public/components";
import { pageNumber, type SearchParams } from "../../../../features/public/page-params";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
}

function findCategory(slug: string) {
  return EDITORIAL_CATEGORIES.find((category) => category.slug === slug) ?? null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = findCategory(slug);

  if (!category) {
    return { title: `Category not found — ${APP_NAME}` };
  }

  return {
    title: `${category.name} — ${APP_NAME}`,
    description: `Published ${category.name.toLowerCase()} coverage.`,
    alternates: { canonical: `/category/${category.slug}` },
  };
}

export default async function CategoryPage({ params, searchParams }: PageProps) {
  const [{ slug }, search] = await Promise.all([params, searchParams]);
  const category = findCategory(slug);

  if (!category) {
    notFound();
  }

  const page = pageNumber(search);
  const { articles, pagination } = await fetchCategoryArticles(slug, { page });

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">{category.name}</h1>
        <p className="text-sm text-zinc-500">
          {pagination.total} published {pagination.total === 1 ? "article" : "articles"}.
        </p>
      </header>

      <ArticleGrid articles={articles} />
      <PaginationControls pagination={pagination} basePath={`/category/${slug}`} />
    </div>
  );
}
