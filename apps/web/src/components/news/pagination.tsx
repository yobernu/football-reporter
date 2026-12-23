import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Pagination } from "@/features/public/types";

export function PaginationControls({
  pagination,
  basePath,
  extraParams = {},
}: {
  pagination: Pagination;
  basePath: string;
  extraParams?: Record<string, string | undefined>;
}) {
  const totalPages = Math.max(1, Math.ceil(pagination.total / pagination.pageSize));
  if (totalPages <= 1) {
    return null;
  }

  const buildHref = (page: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(extraParams)) {
      if (value) {
        search.set(key, value);
      }
    }
    if (page > 1) {
      search.set("page", String(page));
    }
    const serialized = search.toString();
    return serialized ? `${basePath}?${serialized}` : basePath;
  };

  return (
    <nav className="flex items-center justify-between gap-4 border-t pt-6" aria-label="Pagination">
      {pagination.page > 1 ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={buildHref(pagination.page - 1)} rel="prev">
            <ArrowLeft aria-hidden />
            Newer
          </Link>
        </Button>
      ) : (
        <span />
      )}

      <span className="text-muted-foreground font-mono text-xs">
        {String(pagination.page).padStart(2, "0")} / {String(totalPages).padStart(2, "0")}
      </span>

      {pagination.page < totalPages ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={buildHref(pagination.page + 1)} rel="next">
            Older
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  );
}
