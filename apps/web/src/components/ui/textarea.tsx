import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "bg-card placeholder:text-muted-foreground w-full min-w-0 rounded-[var(--radius-compact)] border px-3 py-2 text-sm transition-colors outline-none focus-visible:border-ring disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
