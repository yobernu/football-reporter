"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../../lib/api-client";

interface OperationsResponse {
  summary: {
    sourcesCount: number;
    newsItemsCount: number;
    failedJobsCount: number;
  };
}

interface JobsResponse {
  jobs: Array<{
    id: string;
    jobType: string;
    status: string;
    attempts: number;
    lastError: string | null;
    createdAt: string;
  }>;
}

export default function AdminOverviewPage() {
  const ops = useQuery({
    queryKey: ["admin", "operations"],
    queryFn: () => apiFetch<OperationsResponse>("/api/v1/admin/operations"),
  });

  const jobs = useQuery({
    queryKey: ["admin", "jobs"],
    queryFn: () => apiFetch<JobsResponse>("/api/v1/admin/jobs"),
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Newsroom Overview</h1>
        <p className="text-sm text-zinc-500">
          Phase 1 &amp; 2 operational metrics: sources, collected news items, and background jobs.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 uppercase">Configured Sources</div>
          <div className="mt-2 text-3xl font-semibold">{ops.data?.summary.sourcesCount ?? "—"}</div>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 uppercase">Collected News Items</div>
          <div className="mt-2 text-3xl font-semibold">
            {ops.data?.summary.newsItemsCount ?? "—"}
          </div>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs font-medium text-zinc-500 uppercase">Failed Jobs</div>
          <div className="mt-2 text-3xl font-semibold">
            {ops.data?.summary.failedJobsCount ?? "—"}
          </div>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Recent Background Jobs</h2>
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs text-zinc-500 uppercase dark:border-zinc-800">
              <tr>
                <th className="px-4 py-3">Job Type</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created (UTC)</th>
                <th className="px-4 py-3">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {(jobs.data?.jobs ?? []).slice(0, 15).map((job) => (
                <tr key={job.id}>
                  <td className="px-4 py-3 font-mono text-xs">{job.jobType}</td>
                  <td className="px-4 py-3">{job.status}</td>
                  <td className="px-4 py-3 text-xs text-zinc-500">{job.createdAt}</td>
                  <td className="px-4 py-3 text-xs text-red-600">{job.lastError ?? "—"}</td>
                </tr>
              ))}
              {!jobs.isLoading && (jobs.data?.jobs.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-zinc-500">
                    No background jobs recorded yet.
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
