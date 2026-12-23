"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowUpRight, OctagonX } from "lucide-react";
import { Callout, PageHeader } from "@/components/admin/primitives";
import { Eyebrow } from "@/components/news/primitives";
import { Button } from "@/components/ui/button";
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
  const loading = ops.isLoading;
  const dash = "—";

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
