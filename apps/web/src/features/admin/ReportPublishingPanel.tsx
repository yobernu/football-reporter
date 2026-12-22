"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../lib/api-client";

interface PublicationState {
  publication: {
    id: string;
    platform: string;
    status: string;
    publicUrl: string | null;
    publishedAt: string | null;
    unpublishedAt: string | null;
    errorMessage: string | null;
  } | null;
}

interface ReportPublishingPanelProps {
  reportId: string;
  editorialStatus: string;
  publicationStatus: string;
  approvable: boolean;
  currentBody: string;
  onDone: () => Promise<void>;
}

const PUBLISHABLE_STATUSES = new Set(["APPROVED", "READY_TO_PUBLISH", "PUBLISHING"]);
const LIVE_STATUSES = new Set(["PUBLISHED", "CORRECTED"]);

export function ReportPublishingPanel({
  reportId,
  editorialStatus,
  publicationStatus,
  approvable,
  currentBody,
  onDone,
}: ReportPublishingPanelProps) {
  const queryClient = useQueryClient();

  const [correctionReason, setCorrectionReason] = useState("");
  const [correctedBody, setCorrectedBody] = useState(currentBody);
  const [retractionReason, setRetractionReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const publicationQuery = useQuery({
    queryKey: ["admin", "report", reportId, "publication"],
    queryFn: () => apiFetch<PublicationState>(`/api/v1/admin/reports/${reportId}/publication`),
  });

  async function refreshAll() {
    await queryClient.invalidateQueries({
      queryKey: ["admin", "report", reportId, "publication"],
    });
    await onDone();
  }

  function failed(mutationError: Error) {
    setNotice(null);
    setError(mutationError.message);
  }

  const publishMutation = useMutation({
    mutationFn: () => apiFetch(`/api/v1/admin/reports/${reportId}/publish`, { method: "POST" }),
    onSuccess: async () => {
      setError(null);
      setNotice("Queued for publication.");
      await refreshAll();
    },
    onError: failed,
  });

  const correctMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/admin/reports/${reportId}/correct`, {
        method: "POST",
        body: JSON.stringify({
          correctionReason: correctionReason.trim(),
          body: correctedBody,
        }),
      }),
    onSuccess: async () => {
      setError(null);
      setNotice("Correction queued. The article stays live while it is applied.");
      setCorrectionReason("");
      await refreshAll();
    },
    onError: failed,
  });

  const retractMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/admin/reports/${reportId}/retract`, {
        method: "POST",
        body: JSON.stringify({ reason: retractionReason.trim() }),
      }),
    onSuccess: async () => {
      setError(null);
      setNotice("Article retracted and removed from the public site.");
      setRetractionReason("");
      await refreshAll();
    },
    onError: failed,
  });

  const publication = publicationQuery.data?.publication ?? null;
  const canPublish = PUBLISHABLE_STATUSES.has(editorialStatus) && approvable;
  const isLive = LIVE_STATUSES.has(editorialStatus) && publicationStatus === "PUBLISHED";
  const bodyChanged = correctedBody.trim() !== currentBody.trim();

  return (
    <section className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold tracking-wide text-zinc-500 uppercase">Publishing</h2>
        <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs dark:bg-zinc-800">
          {publicationStatus}
        </span>
        {publication ? (
          <span className="text-xs text-zinc-500">
            website: {publication.status}
            {publication.publishedAt ? ` · published ${publication.publishedAt}` : ""}
            {publication.unpublishedAt ? ` · unpublished ${publication.unpublishedAt}` : ""}
          </span>
        ) : (
          <span className="text-xs text-zinc-500">Never published.</span>
        )}
      </div>

      {publication?.publicUrl && publication.status === "PUBLISHED" ? (
        <a
          href={publication.publicUrl}
          target="_blank"
          rel="noreferrer"
          className="block text-sm underline"
        >
          View the live article
        </a>
      ) : null}

      {publication?.errorMessage ? (
        <p className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Last publish attempt failed: {publication.errorMessage}
        </p>
      ) : null}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {notice ? <p className="text-sm text-green-700">{notice}</p> : null}

      {canPublish ? (
        <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <h3 className="text-sm font-medium">Publish now</h3>
          <p className="text-xs text-zinc-500">
            Queues this approved report for immediate publication. Eligibility is checked again at
            publish time, and the kill switch does not block a manual publication.
          </p>
          <button
            type="button"
            disabled={publishMutation.isPending}
            onClick={() => publishMutation.mutate()}
            className="rounded bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {publishMutation.isPending ? "Queueing..." : "Publish to the website"}
          </button>
        </div>
      ) : null}

      {isLive ? (
        <>
          <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <h3 className="text-sm font-medium">Issue a correction</h3>
            <p className="text-xs text-zinc-500">
              The article stays live. The reason below is published on the article as a correction
              notice, and the text readers saw is kept in the revision history.
            </p>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Correction reason (published)</span>
              <input
                value={correctionReason}
                onChange={(event) => setCorrectionReason(event.target.value)}
                placeholder="e.g. The reported fee was corrected from £40m to £30m"
                className="w-full rounded border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-500">Corrected body</span>
              <textarea
                value={correctedBody}
                rows={10}
                onChange={(event) => setCorrectedBody(event.target.value)}
                className="w-full rounded border border-zinc-300 px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            </label>
            <button
              type="button"
              disabled={
                correctionReason.trim().length < 3 || !bodyChanged || correctMutation.isPending
              }
              onClick={() => correctMutation.mutate()}
              className="rounded bg-violet-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              {correctMutation.isPending ? "Queueing..." : "Publish correction"}
            </button>
            {!bodyChanged ? (
              <p className="text-xs text-zinc-500">Change the body text to issue a correction.</p>
            ) : null}
          </div>

          <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <h3 className="text-sm font-medium text-red-700">Retract this article</h3>
            <p className="text-xs text-zinc-500">
              Removes the article from the public site immediately. Use this when the story should
              not have run at all; use a correction when the story stands but a detail was wrong.
            </p>
            <input
              value={retractionReason}
              onChange={(event) => setRetractionReason(event.target.value)}
              placeholder="Retraction reason (required)"
              className="w-full rounded border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={retractionReason.trim().length < 3 || retractMutation.isPending}
              onClick={() => retractMutation.mutate()}
              className="rounded bg-red-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              {retractMutation.isPending ? "Retracting..." : "Retract and unpublish"}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
