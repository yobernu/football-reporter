"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ReportPublishingPanel } from "../../../../../features/admin/ReportPublishingPanel";
import { verificationBadgeClass } from "../../../../../features/admin/verification";
import { apiFetch } from "../../../../../lib/api-client";

interface ValidationFinding {
  code: string;
  severity: "error" | "warning";
  message: string;
  quote: string | null;
}

interface ReportDetailResponse {
  report: {
    id: string;
    storyId: string;
    title: string;
    slug: string;
    summary: string;
    body: string;
    primaryCategory: string;
    reportType: string;
    confirmationStatus: string;
    editorialStatus: string;
    publicationStatus: string;
    rejectionReason: string | null;
    generatedBy: string;
    promptVersion: string | null;
    modelName: string | null;
    createdAt: string;
    updatedAt: string;
  };
  story: {
    id: string;
    title: string;
    verificationStatus: string;
    transferStage: string | null;
    importanceScore: string;
  };
  sources: Array<{
    id: string;
    evidenceId: string;
    attributionText: string;
    claimText: string;
    evidenceLevel: string;
    sourceIndependenceGroup: string;
    confidence: string;
    evaluationReason: string;
    originalTitle: string;
    originalUrl: string;
    permittedExcerpt: string;
    publishedAt: string | null;
    sourceName: string;
    sourceReliability: string;
  }>;
  revisions: Array<{
    id: string;
    title: string;
    revisionReason: string;
    revisionType: string;
    editedBy: string;
    createdAt: string;
  }>;
  validation: {
    valid: boolean;
    autoPublishEligible: boolean;
    approvable: boolean;
    confirmationCeiling: string;
    findings: ValidationFinding[];
  };
}

const TERMINAL_STATUSES = new Set(["REJECTED", "RETRACTED", "PUBLISHED"]);

export default function AdminReportDetailPage() {
  const params = useParams<{ id: string }>();
  const reportId = params.id;
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [revisionReason, setRevisionReason] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "report", reportId],
    queryFn: () => apiFetch<ReportDetailResponse>(`/api/v1/admin/reports/${reportId}`),
  });

  const report = query.data?.report;

  // Seed the editor from the server copy whenever a fresh version arrives.
  useEffect(() => {
    if (report) {
      setTitle(report.title);
      setSummary(report.summary);
      setBody(report.body);
    }
  }, [report?.id, report?.updatedAt, report]);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["admin", "report", reportId] });
    await queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/admin/reports/${reportId}`, {
        method: "PATCH",
        body: JSON.stringify({ title, summary, body, revisionReason: revisionReason.trim() }),
      }),
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("Changes saved and a revision was recorded.");
      setRevisionReason("");
      await refresh();
    },
    onError: (error: Error) => {
      setActionNotice(null);
      setActionError(error.message);
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => apiFetch(`/api/v1/admin/reports/${reportId}/approve`, { method: "POST" }),
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("Approved and queued for publishing.");
      await refresh();
    },
    onError: (error: Error) => {
      setActionNotice(null);
      setActionError(error.message);
    },
  });

  const rejectMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/admin/reports/${reportId}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: rejectionReason.trim() }),
      }),
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("Report rejected.");
      setRejectionReason("");
      await refresh();
    },
    onError: (error: Error) => {
      setActionNotice(null);
      setActionError(error.message);
    },
  });

  if (query.isLoading) {
    return <div className="text-sm text-zinc-500">Loading report...</div>;
  }

  if (query.isError || !query.data || !report) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-red-600">
          {query.error instanceof Error ? query.error.message : "Report could not be loaded."}
        </p>
        <Link href="/admin/reports" className="text-sm underline">
          Back to the review queue
        </Link>
      </div>
    );
  }

  const { story, sources, revisions, validation } = query.data;
  const errors = validation.findings.filter((item) => item.severity === "error");
  const warnings = validation.findings.filter((item) => item.severity === "warning");
  const isTerminal = TERMINAL_STATUSES.has(report.editorialStatus);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/admin/reports" className="text-xs text-zinc-500 hover:underline">
          ← Back to the review queue
        </Link>
        <h1 className="text-2xl font-semibold">{report.title}</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono dark:bg-zinc-800">
            {report.editorialStatus}
          </span>
          <span className="rounded bg-sky-100 px-2 py-0.5 text-sky-800">
            {report.confirmationStatus}
          </span>
          <span
            className={`rounded px-2 py-0.5 font-medium ${verificationBadgeClass(
              story.verificationStatus,
            )}`}
          >
            evidence: {story.verificationStatus}
          </span>
          <span className="text-zinc-500">
            {report.generatedBy}
            {report.modelName ? ` · ${report.modelName}` : ""}
            {report.promptVersion ? ` · prompt ${report.promptVersion}` : ""}
          </span>
          <Link href={`/admin/stories/${story.id}`} className="text-zinc-500 underline">
            View story
          </Link>
        </div>
        {report.rejectionReason ? (
          <p className="text-sm text-red-600">Rejected: {report.rejectionReason}</p>
        ) : null}
      </div>

      <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Editorial validation
        </h2>
        <p className="mt-2 text-sm">
          Strongest wording the evidence supports:{" "}
          <span className="font-medium">{validation.confirmationCeiling}</span>.{" "}
          {validation.autoPublishEligible
            ? "This report passes every rule and could publish automatically."
            : validation.approvable
              ? "Automation is blocked, but an editor may approve this report."
              : "This report cannot be approved until the errors below are fixed."}
        </p>

        {errors.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {errors.map((item, index) => (
              <li
                key={`${item.code}-${index}`}
                className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"
              >
                <span className="font-mono text-xs">{item.code}</span>
                <p className="mt-1">{item.message}</p>
                {item.quote ? (
                  <p className="mt-1 text-xs italic">&ldquo;{item.quote}&rdquo;</p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {warnings.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {warnings.map((item, index) => (
              <li
                key={`${item.code}-${index}`}
                className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
              >
                <span className="font-mono text-xs">{item.code}</span>
                <p className="mt-1">{item.message}</p>
              </li>
            ))}
          </ul>
        ) : null}

        {validation.findings.length === 0 ? (
          <p className="mt-3 text-sm text-green-700">No findings.</p>
        ) : null}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Draft</h2>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Headline</span>
            <input
              value={title}
              disabled={isTerminal}
              onChange={(event) => setTitle(event.target.value)}
              className="w-full rounded border border-zinc-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Summary</span>
            <textarea
              value={summary}
              disabled={isTerminal}
              rows={3}
              onChange={(event) => setSummary(event.target.value)}
              className="w-full rounded border border-zinc-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Body</span>
            <textarea
              value={body}
              disabled={isTerminal}
              rows={16}
              onChange={(event) => setBody(event.target.value)}
              className="w-full rounded border border-zinc-300 px-3 py-2 font-mono text-xs disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-zinc-500">Reason for this edit (required)</span>
            <input
              value={revisionReason}
              disabled={isTerminal}
              onChange={(event) => setRevisionReason(event.target.value)}
              placeholder="e.g. Tightened the headline wording"
              className="w-full rounded border border-zinc-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </label>
          <button
            type="button"
            disabled={isTerminal || revisionReason.trim().length < 3 || saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="rounded bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {saveMutation.isPending ? "Saving..." : "Save revision"}
          </button>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Cited evidence ({sources.length})
          </h2>
          {sources.map((source) => (
            <div
              key={source.id}
              className="rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded px-2 py-0.5 font-medium ${verificationBadgeClass(
                    source.evidenceLevel,
                  )}`}
                >
                  {source.evidenceLevel}
                </span>
                <span className="text-zinc-500">
                  {source.sourceName} · {source.sourceReliability}
                </span>
                <span className="font-mono text-zinc-500">{source.sourceIndependenceGroup}</span>
              </div>
              <p className="mt-2 font-medium">{source.claimText}</p>
              <p className="mt-1 text-xs text-zinc-500">{source.evaluationReason}</p>
              <a
                href={source.originalUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 block text-xs underline"
              >
                {source.originalTitle}
              </a>
              <p className="mt-1 text-xs text-zinc-500">{source.permittedExcerpt}</p>
            </div>
          ))}
          {sources.length === 0 ? (
            <p className="text-sm text-red-600">
              This report cites no evidence and can never be published.
            </p>
          ) : null}
        </section>
      </div>

      {actionError ? <p className="text-sm text-red-600">{actionError}</p> : null}
      {actionNotice ? <p className="text-sm text-green-700">{actionNotice}</p> : null}

      <section className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Approve</h2>
          <p className="text-xs text-zinc-500">
            Moves the report to READY_TO_PUBLISH. Validation runs again first and integrity errors
            cannot be overridden.
          </p>
          <button
            type="button"
            disabled={isTerminal || !validation.approvable || approveMutation.isPending}
            onClick={() => approveMutation.mutate()}
            className="rounded bg-green-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {approveMutation.isPending ? "Approving..." : "Approve & queue for publishing"}
          </button>
        </div>

        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Reject</h2>
          <input
            value={rejectionReason}
            disabled={isTerminal}
            onChange={(event) => setRejectionReason(event.target.value)}
            placeholder="Reason (required)"
            className="w-full rounded border border-zinc-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"
          />
          <button
            type="button"
            disabled={isTerminal || rejectionReason.trim().length < 3 || rejectMutation.isPending}
            onClick={() => rejectMutation.mutate()}
            className="rounded bg-red-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {rejectMutation.isPending ? "Rejecting..." : "Reject report"}
          </button>
        </div>
      </section>

      <ReportPublishingPanel
        reportId={report.id}
        editorialStatus={report.editorialStatus}
        publicationStatus={report.publicationStatus}
        approvable={validation.approvable}
        currentBody={report.body}
        onDone={refresh}
      />

      {revisions.length > 0 ? (
        <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Revision history
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            {revisions.map((revision) => (
              <li
                key={revision.id}
                className="border-l-2 border-zinc-200 pl-3 dark:border-zinc-700"
              >
                <p className="text-xs text-zinc-500">
                  {revision.createdAt}
                  <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 font-mono dark:bg-zinc-800">
                    {revision.revisionType}
                  </span>
                </p>
                <p>{revision.revisionReason}</p>
                <p className="text-xs text-zinc-500">Previous headline: {revision.title}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
