"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2, RotateCw } from "lucide-react";
import { Cell, DataTable, EmptyRow, FilterPills, Row } from "@/components/admin/data-table";
import { ActionResult, PageHeader } from "@/components/admin/primitives";
import { MonoValue, StatusBadge, Timestamp } from "@/components/admin/status";
import { Eyebrow } from "@/components/news/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
    <>
      <PageHeader
        eyebrow="Operations"
        title="Jobs &"
        accent="source health"
        description="Background job outcomes and per-source collection health. A failing source is isolated here: it does not stop the rest of the pipeline."
      />

      <div className="space-y-10">
        <ActionResult error={error} notice={notice} />

        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Eyebrow index={1}>Background jobs</Eyebrow>
            <div className="flex flex-wrap items-center gap-3">
              <FilterPills
                options={JOB_STATUS_FILTERS}
                value={statusFilter}
                onChange={setStatusFilter}
              />
              <span className="text-muted-foreground text-xs tabular-nums">
                {jobs.data?.pagination.total ?? 0} matching
              </span>
            </div>
          </div>

          <DataTable
            columns={["Job type", "Status", "Attempts", "Created (UTC)", "Last error", ""]}
          >
            {(jobs.data?.jobs ?? []).map((job) => (
              <Row key={job.id}>
                <Cell>
                  <MonoValue>{job.jobType}</MonoValue>
                </Cell>
                <Cell>
                  <StatusBadge kind="processing" value={job.status} withIcon />
                </Cell>
                <Cell className="text-xs">
                  <span className="font-mono tabular-nums">
                    {job.attempts}/{job.maxAttempts}
                  </span>
                  {job.attemptsExhausted ? (
                    <Badge variant="destructive" className="ml-2">
                      exhausted
                    </Badge>
                  ) : null}
                </Cell>
                <Cell>
                  <Timestamp value={job.createdAt} />
                </Cell>
                <Cell className="text-destructive max-w-md text-xs break-words">
                  {job.lastError ?? "—"}
                </Cell>
                <Cell>
                  {job.retryable ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={retryMutation.isPending}
                      onClick={() => retryMutation.mutate(job.id)}
                    >
                      <RotateCw aria-hidden />
                      Retry
                    </Button>
                  ) : null}
                </Cell>
              </Row>
            ))}

            {!jobs.isLoading && (jobs.data?.jobs.length ?? 0) === 0 ? (
              <EmptyRow colSpan={6}>No jobs match this filter.</EmptyRow>
            ) : null}
          </DataTable>
        </section>

        <section>
          <Eyebrow index={2} className="mb-4">
            Source health
          </Eyebrow>

          <DataTable
            columns={[
              "Source",
              "Health",
              "Last success (UTC)",
              "Last failure (UTC)",
              "Last 24h",
              "Last error",
            ]}
          >
            {(health.data?.sources ?? []).map((source) => (
              <Row key={source.id}>
                <Cell>
                  <div className="font-medium">{source.name}</div>
                  <div className="text-muted-foreground mt-0.5 text-xs">
                    {source.sourceType} · {source.reliabilityLevel}
                  </div>
                </Cell>
                <Cell>
                  <StatusBadge kind="health" value={source.health} withIcon />
                </Cell>
                <Cell>
                  <Timestamp value={source.lastSuccessAt} />
                </Cell>
                <Cell>
                  <Timestamp value={source.lastFailureAt} />
                </Cell>
                <Cell className="font-mono text-xs tabular-nums">
                  {source.failures24h}/{source.attempts24h} failed
                </Cell>
                <Cell className="text-destructive max-w-xs text-xs break-words">
                  {source.lastErrorMessage
                    ? `${source.lastHttpStatus ? `${source.lastHttpStatus}: ` : ""}${source.lastErrorMessage}`
                    : "—"}
                </Cell>
              </Row>
            ))}

            {health.isLoading ? (
              <EmptyRow colSpan={6}>
                <Loader2 className="inline size-4 animate-spin" aria-hidden />
              </EmptyRow>
            ) : null}

            {!health.isLoading && (health.data?.sources.length ?? 0) === 0 ? (
              <EmptyRow colSpan={6}>No sources are configured yet.</EmptyRow>
            ) : null}
          </DataTable>
        </section>
      </div>
    </>
  );
}
