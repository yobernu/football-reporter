"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowUpRight, KeyRound, OctagonX } from "lucide-react";
import { Callout, PageHeader } from "@/components/admin/primitives";
import { Eyebrow } from "@/components/news/primitives";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/admin/status";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { apiFetch } from "../../../lib/api-client";

interface OperationsResponse {
  summary: {
    sourcesTotal: number;
    sourcesActive: number;
    sourcesFailing: number;
    newsItemsTotal: number;
    newsItemsPending: number;
    storiesOpen: number;
    reportsAwaitingReview: number;
    reportsPublished: number;
    jobsPending: number;
    jobsFailed: number;
    killSwitchEngaged: boolean;
  };
  aiSpend: {
    todayUsd: number;
    dailyLimitUsd: number | null;
    budgetUsedFraction: number | null;
    runsToday: number;
    unpricedRunsToday: number;
  };
  aiKeys: {
    keys: Array<{
      provider: string;
      label: string;
      fingerprint: string;
      status: "available" | "cooling" | "exhausted" | "disabled";
      cooldownUntil: string | null;
      reason: string | null;
      successCount: number;
      failureCount: number;
      lastUsedAt: string | null;
    }>;
    total: number;
    available: number;
    nextAvailableAt: string | null;
  };
}

/**
 * Key quota status, in the vocabulary the health badge already speaks. Cooling is a per-minute
 * limit that clears in seconds, so it reads as degraded rather than as a failure; disabled is a
 * key the provider rejected, which no amount of waiting fixes.
 */
const KEY_HEALTH = {
  available: "healthy",
  cooling: "degraded",
  exhausted: "failing",
  disabled: "inactive",
} as const;

/** "in 3h 12m", for a quota deadline. Relative, because the absolute time is rarely the point. */
function untilLabel(iso: string | null): string | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) {
    return "any moment";
  }
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) {
    return `in ${minutes}m`;
  }
  return `in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Metric({
  label,
  value,
  detail,
  href,
  loading,
  attention = false,
}: {
  label: string;
  value: number | string;
  detail?: string;
  href?: string;
  loading: boolean;
  attention?: boolean;
}) {
  const body = (
    <div
      className={cn(
        "bg-card flex h-full flex-col justify-between gap-6 rounded-[var(--radius-card)] border p-5 transition-colors",
        attention && "border-warning/45 bg-warning/5",
        href && "hover:border-foreground/25",
      )}
    >
      <Eyebrow muted={!attention}>{label}</Eyebrow>
      <div className="space-y-1">
        {loading ? (
          <Skeleton className="h-9 w-16" />
        ) : (
          <p className="text-[2.25rem] leading-none font-semibold tracking-tight tabular-nums">
            {value}
          </p>
        )}
        {detail ? <p className="text-muted-foreground text-xs">{detail}</p> : null}
      </div>
    </div>
  );

  return href ? (
    <Link href={href} className="group block h-full">
      {body}
    </Link>
  ) : (
    body
  );
}

export default function AdminOverviewPage() {
  const ops = useQuery({
    queryKey: ["admin", "operations"],
    queryFn: () => apiFetch<OperationsResponse>("/api/v1/admin/operations"),
    refetchInterval: 30_000,
  });

  const summary = ops.data?.summary;
  const aiKeys = ops.data?.aiKeys;
  const aiSpend = ops.data?.aiSpend;
  const loading = ops.isLoading;
  const dash = "—";

  // Only a real shortage is worth an alarm: no configured key is the deterministic-fallback
  // setup, which is a supported way to run and not a fault.
  const keysExhausted = aiKeys !== undefined && aiKeys.total > 0 && aiKeys.available === 0;
  const recoversIn = untilLabel(aiKeys?.nextAvailableAt ?? null);

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="The newsroom"
        accent="right now"
        description="Pipeline state from collection through to publication. Figures refresh every thirty seconds."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/" target="_blank" rel="noreferrer">
              Public site
              <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        }
      />

      <div className="space-y-10">
        {summary?.killSwitchEngaged ? (
          <div className="border-destructive/40 bg-destructive/8 flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-card)] border p-5">
            <div className="flex items-start gap-3">
              <OctagonX className="text-destructive mt-0.5 size-5 shrink-0" aria-hidden />
              <div className="space-y-1">
                <p className="text-destructive text-sm font-semibold">
                  The global kill switch is engaged.
                </p>
                <p className="text-muted-foreground text-sm">
                  Nothing publishes automatically. Editors can still publish an approved report by
                  hand.
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/admin/policies">Review policies</Link>
            </Button>
          </div>
        ) : null}

        <section>
          <Eyebrow index={1} className="mb-4">
            Editorial
          </Eyebrow>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Metric
              loading={loading}
              label="Awaiting review"
              value={summary?.reportsAwaitingReview ?? dash}
              detail="Reports a human still has to decide on"
              href="/admin/reports"
              attention={(summary?.reportsAwaitingReview ?? 0) > 0}
            />
            <Metric
              loading={loading}
              label="Open stories"
              value={summary?.storiesOpen ?? dash}
              detail="Grouped and still developing"
              href="/admin/stories"
            />
            <Metric
              loading={loading}
              label="Published articles"
              value={summary?.reportsPublished ?? dash}
              detail="Live on the public site"
            />
          </div>
        </section>

        <section>
          <Eyebrow index={2} className="mb-4">
            Ingestion
          </Eyebrow>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Metric
              loading={loading}
              label="Active sources"
              value={summary ? `${summary.sourcesActive}/${summary.sourcesTotal}` : dash}
              detail={
                summary && summary.sourcesFailing > 0
                  ? `${summary.sourcesFailing} failing their last fetch`
                  : "All collecting normally"
              }
              href="/admin/sources"
              attention={(summary?.sourcesFailing ?? 0) > 0}
            />
            <Metric
              loading={loading}
              label="News items"
              value={summary?.newsItemsTotal ?? dash}
              detail={summary ? `${summary.newsItemsPending} still in the pipeline` : undefined}
              href="/admin/news"
            />
            <Metric
              loading={loading}
              label="Failed jobs"
              value={summary?.jobsFailed ?? dash}
              detail={summary ? `${summary.jobsPending} pending` : undefined}
              href="/admin/operations"
              attention={(summary?.jobsFailed ?? 0) > 0}
            />
          </div>
        </section>

        <section>
          <Eyebrow index={3} className="mb-4">
            AI capacity
          </Eyebrow>

          {keysExhausted ? (
            <div className="border-warning/45 bg-warning/5 mb-4 flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-card)] border p-5">
              <div className="flex items-start gap-3">
                <KeyRound className="text-warning mt-0.5 size-5 shrink-0" aria-hidden />
                <div className="space-y-1">
                  <p className="text-sm font-semibold">Every AI key is out of quota.</p>
                  <p className="text-muted-foreground text-sm">
                    Report generation is paused{recoversIn ? ` and resumes ${recoversIn}` : ""}.
                    Collection, classification and publishing continue; stories wait in the queue
                    and are written when quota returns.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Metric
              loading={loading}
              label="Keys with quota"
              value={aiKeys ? `${aiKeys.available}/${aiKeys.total}` : dash}
              detail={
                aiKeys && aiKeys.total === 0
                  ? "No provider key has been used yet"
                  : keysExhausted
                    ? (recoversIn ?? "Waiting on a quota reset")
                    : "Rotating across the pool"
              }
              attention={keysExhausted}
            />
            <Metric
              loading={loading}
              label="Spend today"
              value={aiSpend ? `$${aiSpend.todayUsd.toFixed(2)}` : dash}
              detail={
                aiSpend?.dailyLimitUsd
                  ? `of a $${aiSpend.dailyLimitUsd.toFixed(2)} ceiling`
                  : "No daily ceiling set"
              }
              attention={(aiSpend?.budgetUsedFraction ?? 0) >= 0.9}
            />
            <Metric
              loading={loading}
              label="AI calls today"
              value={aiSpend?.runsToday ?? dash}
              detail={
                aiSpend && aiSpend.unpricedRunsToday > 0
                  ? `${aiSpend.unpricedRunsToday} on an unpriced model — the total is an undercount`
                  : "Classification, evidence, reporting and review"
              }
              attention={(aiSpend?.unpricedRunsToday ?? 0) > 0}
            />
          </div>

          {aiKeys && aiKeys.keys.length > 0 ? (
            <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {aiKeys.keys.map((key) => (
                <li
                  key={`${key.provider}-${key.label}-${key.fingerprint}`}
                  className="bg-card flex items-center justify-between gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-xs"
                >
                  <span className="font-mono">
                    {key.label} <span className="text-muted-foreground">{key.fingerprint}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {key.status === "available" ? null : (
                      <span className="text-muted-foreground">
                        {untilLabel(key.cooldownUntil) ?? key.reason ?? ""}
                      </span>
                    )}
                    <StatusBadge kind="health" value={KEY_HEALTH[key.status]} />
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {ops.isError ? (
          <Callout tone="danger">
            {ops.error instanceof Error
              ? ops.error.message
              : "Operations data could not be loaded."}
          </Callout>
        ) : null}
      </div>
    </>
  );
}
