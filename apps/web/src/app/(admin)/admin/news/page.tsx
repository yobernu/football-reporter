"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../../../lib/api-client";

interface NewsItemsResponse {
  items: Array<{
    id: string;
    sourceName: string | null;
    originalTitle: string;
    originalUrl: string;
    permittedExcerpt: string;
    publishedAt: string | null;
    collectedAt: string;
    isDuplicate: boolean;
    processingStatus: string;
  }>;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
  };
}

export default function AdminIncomingNewsPage() {
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ["admin", "news-items", page],
    queryFn: () => apiFetch<NewsItemsResponse>(`/api/v1/admin/news-items?page=${page}&pageSize=20`),
  });

  const items = query.data?.items ?? [];
  const total = query.data?.pagination.total ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Incoming News Items</h1>
        <p className="text-sm text-zinc-500">
          Normalized items collected from active sources with deduplication state ({total} total).
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs text-zinc-500 uppercase dark:border-zinc-800">
            <tr>
              <th className="px-4 py-3">Title &amp; Excerpt</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Collected (UTC)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="max-w-lg px-4 py-3">
                  <a
                    href={item.originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium hover:underline"
                  >
                    {item.originalTitle}
                  </a>
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-500">{item.permittedExcerpt}</p>
                </td>
                <td className="px-4 py-3 text-xs">{item.sourceName ?? "—"}</td>
                <td className="px-4 py-3">
                  <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-xs dark:bg-zinc-800">
                    {item.processingStatus}
                  </span>
                  {item.isDuplicate ? (
                    <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                      Duplicate
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-xs text-zinc-500">{item.collectedAt}</td>
              </tr>
            ))}
            {!query.isLoading && items.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-zinc-500">
                  No collected news items yet. Add a source and trigger collection.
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
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="rounded border border-zinc-300 px-3 py-1 disabled:opacity-40 dark:border-zinc-700"
        >
          Previous
        </button>
        <span className="text-xs text-zinc-500">Page {page}</span>
        <button
          type="button"
          disabled={page * 20 >= total}
          onClick={() => setPage((p) => p + 1)}
          className="rounded border border-zinc-300 px-3 py-1 disabled:opacity-40 dark:border-zinc-700"
        >
          Next
        </button>
      </div>
    </div>
  );
}
