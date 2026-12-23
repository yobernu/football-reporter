import { AlertTriangle, BadgeCheck, CircleHelp, FileText, Scale } from "lucide-react";
import type { ComponentProps } from "react";
import { Badge } from "@/components/ui/badge";
import { confirmationLabel } from "@/features/public/formatting";
import { cn } from "@/lib/utils";

type BadgeVariant = ComponentProps<typeof Badge>["variant"];

/**
 * How well a claim is sourced is the most important thing on the page, so it gets a
 * consistent icon and colour everywhere it appears (BR-002).
 */
const PRESENTATION: Record<string, { variant: BadgeVariant; Icon: typeof BadgeCheck }> = {
  official: { variant: "success", Icon: BadgeCheck },
  confirmed: { variant: "success", Icon: BadgeCheck },
  reported: { variant: "accent", Icon: FileText },
  attributed_report: { variant: "warning", Icon: Scale },
  rumor: { variant: "warning", Icon: CircleHelp },
  disputed: { variant: "destructive", Icon: AlertTriangle },
};

export function ConfirmationBadge({
  status,
  className,
  showIcon = true,
}: {
  status: string;
  className?: string;
  showIcon?: boolean;
}) {
  const { label } = confirmationLabel(status);
  const { variant, Icon } = PRESENTATION[status] ?? {
    variant: "secondary" as const,
    Icon: CircleHelp,
  };

  return (
    <Badge variant={variant} className={cn("gap-1", className)}>
      {showIcon ? <Icon aria-hidden /> : null}
      {label}
    </Badge>
  );
}

export function CorrectedBadge() {
  return (
    <Badge variant="accent" className="gap-1">
      <FileText aria-hidden />
      Corrected
    </Badge>
  );
}
