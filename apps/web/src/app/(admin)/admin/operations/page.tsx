"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../../../lib/api-client";

interface ProcessingJob {
  id: string;
  jobType: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  scheduledAt: string;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  retryable: boolean;
  attemptsExhausted: boolean;
}

interface JobsResponse {
  jobs: ProcessingJob[];
  pagination: { page: number; pageSize: number; total: number };
}

interface SourceHealth {
  id: string;
  name: string;
  sourceType: string;
  reliabilityLevel: string;
  isActive: boolean;
  health: "healthy" | "degraded" | "failing" | "stale" | "inactive";
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  attempts24h: number;
  failures24h: number;
  lastErrorMessage: string | null;
  lastHttpStatus: number | null;
}

interface SourceHealthResponse {
  sources: SourceHealth[];
}

const JOB_STATUS_FILTERS = ["", "FAILED", "PENDING", "RUNNING", "SUCCESS"] as const;

const HEALTH_CLASSES: Record<SourceHealth["health"], string> = {
  healthy: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  degraded: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  failing: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  stale: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  inactive: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};

const JOB_STATUS_CLASSES: Record<string, string> = {
  FAILED: "bg-red-100 text-red-800",
  PENDING: "bg-amber-100 text-amber-900",
  RUNNING: "bg-sky-100 text-sky-800",
  SUCCESS: "bg-green-100 text-green-800",
};

export default function AdminOperationsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>("FAILED");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const jobs = useQuery({
    queryKey: ["admin", "jobs", statusFilter],
    queryFn: () =>
      apiFetch<JobsResponse>(
        `/api/v1/admin/jobs?pageSize=50${statusFilter ? `&status=${statusFilter}` : ""}`,
      ),
    // Jobs move on their own; keep the view close to live without hammering the API.
    refetchInterval: 15_000,
  });

  const health = useQuery({
    queryKey: ["admin", "source-health"],
    queryFn: () => apiFetch<SourceHealthResponse>("/api/v1/admin/source-health"),
    refetchInterval: 30_000,
  });

  const retryMutation = useMutation({
    mutationFn: (jobId: string) =>
      apiFetch(`/api/v1/admin/jobs/${jobId}/retry`, { method: "POST" }),
    onSuccess: async () => {
      setError(null);
      setNotice("Job re-queued.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "jobs"] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "operations"] });
    },
    onError: (mutationError: Error) => {
      setNotice(null);
      setError(mutationError.message);
    },
  });

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Jobs &amp; Operations</h1>
        <p className="text-sm text-zinc-500">
          Background job outcomes and per-source collection health. A failing source is isolated
          here: it does not stop the rest of the pipeline.
        </p>
      </header>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {notice ? <p className="text-sm text-green-700">{notice}</p> : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold tracking-wide text-zinc-500 uppercase">
            Background jobs
          </h2>
          <div className="flex items-center gap-1">
            {JOB_STATUS_FILTERS.map((status) => (
              <button
                key={status || "ALL"}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded px-2.5 py-1 text-xs font-medium ${
                  statusFilter === status
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                }`}
              >
                {status || "All"}
              </button>
            ))}
          </div>
          <span className="text-xs text-zinc-500">{jobs.data?.pagination.total ?? 0} matching</span>
        </div>

        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs tracking-wide text-zinc-500 uppercase dark:border-zinc-800">
              <tr>
                <th className="px-4 py-3">Job type</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Attempts</th>
                <th className="px-4 py-3">Created (UTC)</th>
                <th className="px-4 py-3">Last error</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {(jobs.data?.jobs ?? []).map((job) => (
                <tr key={job.id}>
                  <td className="px-4 py-3 font-mono text-xs">{job.jobType}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-medium ${
                        JOB_STATUS_CLASSES[job.status] ?? "bg-zinc-100 text-zinc-700"
                      }`}
                    >
                      {job.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {job.attempts}/{job.maxAttempts}
                    {job.attemptsExhausted ? (
                      <span className="ml-1 text-red-600">exhausted</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-500">{job.createdAt}</td>
                  <td className="max-w-md px-4 py-3 text-xs break-words text-red-600">
                    {job.lastError ?? "—"}
                  </td>
                  <td className="px-4 py-3">
                    {job.retryable ? (
                      <button
                        type="button"
                        disabled={retryMutation.isPending}
                        onClick={() => retryMutation.mutate(job.id)}
                        className="rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        Retry
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {!jobs.isLoading && (jobs.data?.jobs.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                    No jobs match this filter.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-wide text-zinc-500 uppercase">
          Source health
        </h2>
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs tracking-wide text-zinc-500 uppercase dark:border-zinc-800">
              <tr>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Health</th>
                <th className="px-4 py-3">Last success (UTC)</th>
                <th className="px-4 py-3">Last failure (UTC)</th>
                <th className="px-4 py-3">24h</th>
                <th className="px-4 py-3">Last error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {(health.data?.sources ?? []).map((source) => (
                <tr key={source.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{source.name}</div>
                    <div className="text-xs text-zinc-500">
                      {source.sourceType} · {source.reliabilityLevel}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-medium ${HEALTH_CLASSES[source.health]}`}
                    >
                      {source.health}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-500">
                    {source.lastSuccessAt ?? "never"}
                  </td>
                  <td className="px-4 py-3 text-xs text-zinc-500">{source.lastFailureAt ?? "—"}</td>
                  <td className="px-4 py-3 text-xs">
                    {source.failures24h}/{source.attempts24h} failed
                  </td>
                  <td className="max-w-xs px-4 py-3 text-xs break-words text-red-600">
                    {source.lastErrorMessage
                      ? `${source.lastHttpStatus ? `${source.lastHttpStatus}: ` : ""}${source.lastErrorMessage}`
                      : "—"}
                  </td>
                </tr>
              ))}
              {!health.isLoading && (health.data?.sources.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                    No sources are configured yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
