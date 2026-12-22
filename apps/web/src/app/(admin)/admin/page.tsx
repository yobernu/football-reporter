"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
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
  tone = "default",
}: {
  label: string;
  value: number | string;
  detail?: string;
  href?: string;
  tone?: "default" | "warning";
}) {
  const card = (
    <div
      className={`h-full rounded-lg border p-5 ${
        tone === "warning"
          ? "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40"
          : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
      } ${href ? "transition hover:border-zinc-400 dark:hover:border-zinc-600" : ""}`}
    >
      <div className="text-xs font-medium text-zinc-500 uppercase">{label}</div>
      <div className="mt-2 text-3xl font-semibold">{value}</div>
      {detail ? <div className="mt-1 text-xs text-zinc-500">{detail}</div> : null}
    </div>
  );

  return href ? <Link href={href}>{card}</Link> : card;
}

export default function AdminOverviewPage() {
  const ops = useQuery({
    queryKey: ["admin", "operations"],
    queryFn: () => apiFetch<OperationsResponse>("/api/v1/admin/operations"),
    refetchInterval: 30_000,
  });

  const summary = ops.data?.summary;
  const dash = "—";

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Newsroom Overview</h1>
        <p className="text-sm text-zinc-500">
          Pipeline state from collection through to publication.
        </p>
      </header>

      {summary?.killSwitchEngaged ? (
        <div className="rounded-lg border border-red-300 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950/40">
          <p className="text-sm font-medium text-red-800 dark:text-red-200">
            The global kill switch is engaged. Nothing publishes automatically.
          </p>
          <Link href="/admin/policies" className="mt-1 inline-block text-xs underline">
            Review editorial policies
          </Link>
        </div>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-wide text-zinc-500 uppercase">Editorial</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Metric
            label="Awaiting review"
            value={summary?.reportsAwaitingReview ?? dash}
            detail="Reports a human still has to decide on"
            href="/admin/reports"
            tone={(summary?.reportsAwaitingReview ?? 0) > 0 ? "warning" : "default"}
          />
          <Metric
            label="Open stories"
            value={summary?.storiesOpen ?? dash}
            detail="Grouped and still developing"
            href="/admin/stories"
          />
          <Metric
            label="Published articles"
            value={summary?.reportsPublished ?? dash}
            detail="Live on the public site"
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-wide text-zinc-500 uppercase">Ingestion</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Metric
            label="Active sources"
            value={summary ? `${summary.sourcesActive}/${summary.sourcesTotal}` : dash}
            detail={
              summary && summary.sourcesFailing > 0
                ? `${summary.sourcesFailing} failing their last fetch`
                : "All collecting normally"
            }
            href="/admin/sources"
            tone={(summary?.sourcesFailing ?? 0) > 0 ? "warning" : "default"}
          />
          <Metric
            label="News items"
            value={summary?.newsItemsTotal ?? dash}
            detail={summary ? `${summary.newsItemsPending} still in the pipeline` : undefined}
            href="/admin/news"
          />
          <Metric
            label="Failed jobs"
            value={summary?.jobsFailed ?? dash}
            detail={summary ? `${summary.jobsPending} pending` : undefined}
            href="/admin/operations"
            tone={(summary?.jobsFailed ?? 0) > 0 ? "warning" : "default"}
          />
        </div>
      </section>

      {ops.isError ? (
        <p className="text-sm text-red-600">
          {ops.error instanceof Error ? ops.error.message : "Operations data could not be loaded."}
        </p>
      ) : null}
    </div>
  );
}
