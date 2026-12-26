import { EDITORIAL_CATEGORIES } from "@football-reporter/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleGrid } from "@/components/news/article-card";
import { PaginationControls } from "@/components/news/pagination";
import { Eyebrow } from "@/components/news/primitives";
import { BreadcrumbStructuredData } from "@/components/seo/structured-data";
import { fetchCategoryArticles } from "@/features/public/api";
import { pageNumber, type SearchParams } from "@/features/public/page-params";
import { cn } from "@/lib/utils";

// Rendering is incremental: each fetch in `features/public/api.ts` declares its own window and
// cache tags, and `POST /api/revalidate` purges them the moment an article changes.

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
    return { title: "Category not found" };
  }

  return {
    title: category.name,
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
    <div className="space-y-8">
      <BreadcrumbStructuredData
        trail={[
          { name: "Home", path: "/" },
          { name: "Sections", path: "/articles" },
          { name: category.name, path: `/category/${category.slug}` },
        ]}
      />
      <header className="space-y-3">
        <Eyebrow index={EDITORIAL_CATEGORIES.indexOf(category) + 1}>Section</Eyebrow>
        <h1 className="text-3xl font-semibold sm:text-4xl">{category.name}</h1>
        <p className="text-muted-foreground font-mono text-xs">
          {pagination.total} published {pagination.total === 1 ? "article" : "articles"}
        </p>
      </header>

      <nav
        className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
        aria-label="Sections"
      >
        {EDITORIAL_CATEGORIES.map((item) => (
          <Link
            key={item.slug}
            href={`/category/${item.slug}`}
            aria-current={item.slug === slug ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors",
              item.slug === slug
                ? "border-transparent bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {item.name}
          </Link>
        ))}
      </nav>

      <ArticleGrid articles={articles} columns={3} />
      <PaginationControls pagination={pagination} basePath={`/category/${slug}`} />
    </div>
  );
}
