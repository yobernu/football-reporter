import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, type, ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "bg-card placeholder:text-muted-foreground h-9 w-full min-w-0 rounded-[var(--radius-compact)] border px-3 py-1 text-sm transition-colors outline-none focus-visible:border-ring disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

/**
 * A native select rather than a Radix one: the filter forms are plain GET forms that must
 * work before any JavaScript loads.
 */
export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "bg-card h-9 w-full rounded-[var(--radius-compact)] border px-3 text-sm transition-colors outline-none focus-visible:border-ring",
        className,
      )}
      {...props}
    />
  );
}
