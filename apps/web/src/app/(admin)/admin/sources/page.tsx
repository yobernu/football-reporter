"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { apiFetch } from "../../../../lib/api-client";

interface SourceRow {
  id: string;
  name: string;
  baseUrl: string;
  sourceType: string;
  endpointUrl: string;
  reliabilityLevel: string;
  licenseType: string;
  isActive: boolean;
  collectionIntervalSeconds: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
}

interface SourceDetailResponse {
  source: SourceRow;
  fetchLogs: Array<{
    id: string;
    status: string;
    startedAt: string;
    itemsFound: number;
    itemsCreated: number;
    errorMessage: string | null;
  }>;
}

export default function AdminSourcesPage() {
  const queryClient = useQueryClient();
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [sourceType, setSourceType] = useState("rss");
  const [reliabilityLevel, setReliabilityLevel] = useState("high");
  const [licenseType, setLicenseType] = useState("public_rss");
  const [formError, setFormError] = useState<string | null>(null);

  const sourcesQuery = useQuery({
    queryKey: ["admin", "sources"],
    queryFn: () => apiFetch<{ sources: SourceRow[] }>("/api/v1/admin/sources"),
  });

  const detailQuery = useQuery({
    queryKey: ["admin", "source", selectedSourceId],
    queryFn: () => apiFetch<SourceDetailResponse>(`/api/v1/admin/sources/${selectedSourceId}`),
    enabled: Boolean(selectedSourceId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/admin/sources", {
        method: "POST",
        body: JSON.stringify({
          name,
          baseUrl,
          endpointUrl,
          sourceType,
          reliabilityLevel,
          licenseType,
        }),
      }),
    onSuccess: () => {
      setName("");
      setBaseUrl("");
      setEndpointUrl("");
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin", "sources"] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : "Failed to create source");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (source: SourceRow) =>
      apiFetch(`/api/v1/admin/sources/${source.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !source.isActive }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "sources"] });
    },
  });

  const collectMutation = useMutation({
    mutationFn: (sourceId: string) =>
      apiFetch(`/api/v1/admin/sources/${sourceId}/collect`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "jobs"] });
    },
  });

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    createMutation.mutate();
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">News Sources</h1>
        <p className="text-sm text-zinc-500">
          Manage permitted RSS, Atom, official feeds, and REST API sources.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-200 bg-white p-5 sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <input
          required
          placeholder="Source name (e.g. BBC Sport Football)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        <input
          required
          type="url"
          placeholder="Base URL (https://www.bbc.co.uk)"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        <input
          required
          type="url"
          placeholder="Feed / API URL"
          value={endpointUrl}
          onChange={(e) => setEndpointUrl(e.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        <select
          value={sourceType}
          onChange={(e) => setSourceType(e.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        >
          <option value="rss">RSS</option>
          <option value="atom">Atom</option>
          <option value="official_feed">Official Feed</option>
          <option value="rest_api">REST API</option>
        </select>
        <select
          value={reliabilityLevel}
          onChange={(e) => setReliabilityLevel(e.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        >
          <option value="official">Official</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <div className="flex gap-2">
          <input
            required
            placeholder="License (public_rss)"
            value={licenseType}
            onChange={(e) => setLicenseType(e.target.value)}
            className="flex-1 rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
          />
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
          >
            Add Source
          </button>
        </div>
        {formError ? <p className="col-span-full text-sm text-red-600">{formError}</p> : null}
      </form>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs text-zinc-500 uppercase dark:border-zinc-800">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Reliability</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Success</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {(sourcesQuery.data?.sources ?? []).map((source) => (
              <tr key={source.id}>
                <td className="px-4 py-3">
                  <div className="font-medium">{source.name}</div>
                  <div className="text-xs text-zinc-500">{source.endpointUrl}</div>
                </td>
                <td className="px-4 py-3 font-mono text-xs">{source.sourceType}</td>
                <td className="px-4 py-3">{source.reliabilityLevel}</td>
                <td className="px-4 py-3">{source.isActive ? "Active" : "Paused"}</td>
                <td className="px-4 py-3 text-xs text-zinc-500">
                  {source.lastSuccessAt ?? "Never"}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => collectMutation.mutate(source.id)}
                      className="rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700"
                    >
                      Collect Now
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleMutation.mutate(source)}
                      className="rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700"
                    >
                      {source.isActive ? "Pause" : "Activate"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedSourceId(source.id)}
                      className="rounded border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700"
                    >
                      Logs
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedSourceId && detailQuery.data ? (
        <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Fetch Logs — {detailQuery.data.source.name}</h2>
            <button
              type="button"
              onClick={() => setSelectedSourceId(null)}
              className="text-xs text-zinc-500 hover:underline"
            >
              Close
            </button>
          </div>
          <div className="mt-3 space-y-2 text-xs">
            {detailQuery.data.fetchLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between border-b border-zinc-100 py-2 dark:border-zinc-800"
              >
                <span>
                  <strong>{log.status}</strong> — {log.startedAt}
                </span>
                <span>
                  found: {log.itemsFound}, created: {log.itemsCreated}
                  {log.errorMessage ? ` (${log.errorMessage})` : ""}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
