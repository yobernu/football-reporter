"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { verificationBadgeClass } from "../../../../features/admin/verification";
import { apiFetch } from "../../../../lib/api-client";

interface StoriesResponse {
  stories: Array<{
    id: string;
    title: string;
    primaryCategory: string;
    storyType: string;
    transferStage: string | null;
    importanceScore: string;
    verificationStatus: string;
    processingStatus: string;
    lastUpdatedAt: string;
    newsItemCount: number;
    evidenceCount: number;
  }>;
  pagination: { page: number; pageSize: number; total: number };
}

const PROCESSING_STATUSES = [
  "",
  "NEW",
  "PROCESSING",
  "AWAITING_EVIDENCE",
  "VERIFIED",
  "NEEDS_REVIEW",
  "MERGED",
  "ARCHIVED",
];

const VERIFICATION_STATUSES = ["", "official", "strong", "moderate", "weak", "conflicting"];

const PAGE_SIZE = 20;

export default function AdminStoriesPage() {
  const [page, setPage] = useState(1);
  const [processingStatus, setProcessingStatus] = useState("");
  const [verificationStatus, setVerificationStatus] = useState("");

  const query = useQuery({
    queryKey: ["admin", "stories", page, processingStatus, verificationStatus],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (processingStatus) {
        params.set("processingStatus", processingStatus);
      }
      if (verificationStatus) {
        params.set("verificationStatus", verificationStatus);
      }
      return apiFetch<StoriesResponse>(`/api/v1/admin/stories?${params.toString()}`);
    },
  });

  const stories = query.data?.stories ?? [];
  const total = query.data?.pagination.total ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Stories</h1>
        <p className="text-sm text-zinc-500">
          Grouped news items with their evidence-backed verification level ({total} total).
        </p>
      </div>

      <div className="flex flex-wrap gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-zinc-500">Processing</span>
          <select
            value={processingStatus}
            onChange={(event) => {
              setProcessingStatus(event.target.value);
              setPage(1);
            }}
            className="rounded border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900"
          >
            {PROCESSING_STATUSES.map((status) => (
              <option key={status || "all"} value={status}>
                {status || "All"}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="text-zinc-500">Verification</span>
          <select
            value={verificationStatus}
            onChange={(event) => {
              setVerificationStatus(event.target.value);
              setPage(1);
            }}
            className="rounded border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-900"
          >
            {VERIFICATION_STATUSES.map((status) => (
              <option key={status || "all"} value={status}>
                {status || "All"}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs text-zinc-500 uppercase dark:border-zinc-800">
            <tr>
              <th className="px-4 py-3">Story</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Verification</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Importance</th>
              <th className="px-4 py-3">Items / Evidence</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {stories.map((story) => (
              <tr key={story.id}>
                <td className="max-w-md px-4 py-3">
                  <Link href={`/admin/stories/${story.id}`} className="font-medium hover:underline">
                    {story.title}
                  </Link>
                  <p className="mt-1 text-xs text-zinc-500">Updated {story.lastUpdatedAt}</p>
                </td>
                <td className="px-4 py-3 text-xs">
                  {story.primaryCategory}
                  {story.transferStage ? (
                    <span className="ml-2 rounded bg-sky-100 px-2 py-0.5 text-sky-800">
                      {story.transferStage}
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${verificationBadgeClass(
                      story.verificationStatus,
                    )}`}
                  >
                    {story.verificationStatus}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs dark:bg-zinc-800">
                    {story.processingStatus}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs">{Number(story.importanceScore).toFixed(1)}</td>
                <td className="px-4 py-3 text-xs text-zinc-500">
                  {story.newsItemCount} / {story.evidenceCount}
                </td>
              </tr>
            ))}
            {!query.isLoading && stories.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                  No stories yet. Collect and classify news items to create stories.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          className="rounded border border-zinc-300 px-3 py-1 disabled:opacity-40 dark:border-zinc-700"
        >
          Previous
        </button>
        <span className="text-xs text-zinc-500">Page {page}</span>
        <button
          type="button"
          disabled={page * PAGE_SIZE >= total}
          onClick={() => setPage((current) => current + 1)}
          className="rounded border border-zinc-300 px-3 py-1 disabled:opacity-40 dark:border-zinc-700"
        >
          Next
        </button>
      </div>
    </div>
  );
}
