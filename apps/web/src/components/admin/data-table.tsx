import type { ComponentProps, ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * One table shell for the whole console. Every listing page used to repeat the same
 * border/overflow/divide incantation, which is how they drifted apart.
 */
export function DataTable({
  columns,
  children,
  className,
}: {
  columns: ReactNode[];
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("bg-card overflow-x-auto rounded-[var(--radius-card)] border", className)}>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b">
            {columns.map((column, index) => (
              // Column headers are fixed per page, so the index is a stable key.
              <th key={index} scope="col" className="eyebrow eyebrow-muted px-4 py-3">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("hover:bg-muted/50 transition-colors", className)} {...props} />;
}

export function Cell({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("px-4 py-3 align-top", className)} {...props} />;
}

/** The "nothing here" row. Takes the column count so the message stays centred. */
export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="text-muted-foreground px-4 py-12 text-center text-sm">
        {children}
      </td>
    </tr>
  );
}

/**
 * Page controls with the mono counter the public site uses. `total` and `pageSize` decide
 * whether Next is reachable, so a page never offers to go past the end.
 */
export function Pager({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));

  if (total <= pageSize) {
    return null;
  }

  return (
    <nav className="mt-5 flex items-center justify-between" aria-label="Pagination">
      <Button
        variant="outline"
        size="sm"
        disabled={page <= 1}
        onClick={() => onPageChange(Math.max(1, page - 1))}
      >
        <ChevronLeft aria-hidden />
        Previous
      </Button>

      <p className="eyebrow eyebrow-muted" aria-live="polite">
        {String(page).padStart(2, "0")} / {String(lastPage).padStart(2, "0")}
      </p>

      <Button
        variant="outline"
        size="sm"
        disabled={page >= lastPage}
        onClick={() => onPageChange(page + 1)}
      >
        Next
        <ChevronRight aria-hidden />
      </Button>
    </nav>
  );
}

/** A set of filter pills, used where a `<select>` would hide the available options. */
export function FilterPills({
  options,
  value,
  onChange,
  allLabel = "All",
}: {
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
  allLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {options.map((option) => (
        <Button
          key={option || "all"}
          type="button"
          size="sm"
          variant={value === option ? "ink" : "outline"}
          onClick={() => onChange(option)}
        >
          {option || allLabel}
        </Button>
      ))}
    </div>
  );
}
