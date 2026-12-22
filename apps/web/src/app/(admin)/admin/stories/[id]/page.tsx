"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { verificationBadgeClass } from "../../../../../features/admin/verification";
import { apiFetch } from "../../../../../lib/api-client";

interface StoryDetailResponse {
  story: {
    id: string;
    title: string;
    slug: string;
    summary: string | null;
    primaryCategory: string;
    storyType: string;
    transferStage: string | null;
    importanceScore: string;
    verificationStatus: string;
    processingStatus: string;
    firstSeenAt: string;
    lastUpdatedAt: string;
  };
  newsItems: Array<{
    id: string;
    relationshipType: string;
    originalTitle: string;
    originalUrl: string;
    permittedExcerpt: string;
    author: string | null;
    publishedAt: string | null;
    collectedAt: string;
    processingStatus: string;
    sourceName: string;
    sourceReliability: string;
  }>;
  evidence: Array<{
    id: string;
    newsItemId: string;
    claimText: string;
    evidenceLevel: string;
    sourceIndependenceGroup: string;
    confidence: string;
    evaluationReason: string;
  }>;
  entities: Array<{
    entityType: string;
    entityId: string;
    teamName: string | null;
    teamSlug: string | null;
    isMonitored: boolean | null;
  }>;
  verification: {
    verificationStatus: string;
    independentSourceCount: number;
    independentGroups: string[];
    hasOfficialSource: boolean;
    hasConflict: boolean;
    autoPublishEligible: boolean;
    reason: string;
  };
}

export default function AdminStoryDetailPage() {
  const params = useParams<{ id: string }>();
  const storyId = params.id;
  const router = useRouter();
  const queryClient = useQueryClient();

  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [splitTitle, setSplitTitle] = useState("");
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "story", storyId],
    queryFn: () => apiFetch<StoryDetailResponse>(`/api/v1/admin/stories/${storyId}`),
  });

  const splitMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ newStoryId: string }>(`/api/v1/admin/stories/${storyId}/split`, {
        method: "POST",
        body: JSON.stringify({
          newsItemIds: selectedItemIds,
          ...(splitTitle.trim() ? { title: splitTitle.trim() } : {}),
        }),
      }),
    onSuccess: async (data) => {
      setActionError(null);
      setSelectedItemIds([]);
      setSplitTitle("");
      await queryClient.invalidateQueries({ queryKey: ["admin", "story", storyId] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "stories"] });
      router.push(`/admin/stories/${data.newStoryId}`);
    },
    onError: (error: Error) => setActionError(error.message),
  });

  const mergeMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/admin/stories/${storyId}/merge`, {
        method: "POST",
        body: JSON.stringify({ targetStoryId: mergeTargetId.trim() }),
      }),
    onSuccess: async () => {
      setActionError(null);
      const target = mergeTargetId.trim();
      setMergeTargetId("");
      await queryClient.invalidateQueries({ queryKey: ["admin", "stories"] });
      router.push(`/admin/stories/${target}`);
    },
    onError: (error: Error) => setActionError(error.message),
  });

  if (query.isLoading) {
    return <div className="text-sm text-zinc-500">Loading story...</div>;
  }

  if (query.isError || !query.data) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-red-600">
          {query.error instanceof Error ? query.error.message : "Story could not be loaded."}
        </p>
        <Link href="/admin/stories" className="text-sm underline">
          Back to stories
        </Link>
      </div>
    );
  }

  const { story, newsItems, evidence, entities, verification } = query.data;
  const evidenceByItem = new Map<string, StoryDetailResponse["evidence"]>();
  for (const record of evidence) {
    const list = evidenceByItem.get(record.newsItemId) ?? [];
    list.push(record);
    evidenceByItem.set(record.newsItemId, list);
  }

  function toggleItem(itemId: string) {
    setSelectedItemIds((current) =>
      current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId],
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/admin/stories" className="text-xs text-zinc-500 hover:underline">
          ← Back to stories
        </Link>
        <h1 className="text-2xl font-semibold">{story.title}</h1>
        <p className="text-sm text-zinc-500">{story.summary}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono dark:bg-zinc-800">
            {story.processingStatus}
          </span>
          <span
            className={`rounded px-2 py-0.5 font-medium ${verificationBadgeClass(
              story.verificationStatus,
            )}`}
          >
            {story.verificationStatus}
          </span>
          <span className="rounded bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">
            {story.primaryCategory}
          </span>
          {story.transferStage ? (
            <span className="rounded bg-sky-100 px-2 py-0.5 text-sky-800">
              {story.transferStage}
            </span>
          ) : null}
          <span className="text-zinc-500">
            Importance {Number(story.importanceScore).toFixed(1)}
          </span>
        </div>
      </div>

      <section className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Verification
        </h2>
        <p className="mt-2 text-sm">{verification.reason}</p>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-zinc-500">Independent sources</dt>
            <dd className="font-medium">{verification.independentSourceCount}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Official source</dt>
            <dd className="font-medium">{verification.hasOfficialSource ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Conflicts</dt>
            <dd className="font-medium">{verification.hasConflict ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Auto-publish eligible</dt>
            <dd className="font-medium">{verification.autoPublishEligible ? "Yes" : "No"}</dd>
          </div>
        </dl>
        {verification.independentGroups.length > 0 ? (
          <p className="mt-3 text-xs text-zinc-500">
            Independence groups: {verification.independentGroups.join(", ")}
          </p>
        ) : null}
        {entities.length > 0 ? (
          <p className="mt-2 text-xs text-zinc-500">
            Clubs:{" "}
            {entities
              .map((entity) => entity.teamName ?? entity.entityId)
              .filter(Boolean)
              .join(", ")}
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Evidence inspector
        </h2>
        {newsItems.map((item) => {
          const records = evidenceByItem.get(item.id) ?? [];
          return (
            <div
              key={item.id}
              className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={selectedItemIds.includes(item.id)}
                  onChange={() => toggleItem(item.id)}
                  className="mt-1"
                  aria-label={`Select ${item.originalTitle} for splitting`}
                />
                <div className="flex-1">
                  <a
                    href={item.originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium hover:underline"
                  >
                    {item.originalTitle}
                  </a>
                  <p className="mt-1 text-xs text-zinc-500">
                    {item.sourceName} · reliability {item.sourceReliability} ·{" "}
                    {item.relationshipType} · published {item.publishedAt ?? "unknown"}
                  </p>
                  <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
                    {item.permittedExcerpt}
                  </p>

                  {records.length > 0 ? (
                    <ul className="mt-3 space-y-2">
                      {records.map((record) => (
                        <li
                          key={record.id}
                          className="rounded border border-zinc-200 p-3 text-sm dark:border-zinc-700"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`rounded px-2 py-0.5 font-medium ${verificationBadgeClass(
                                record.evidenceLevel,
                              )}`}
                            >
                              {record.evidenceLevel}
                            </span>
                            <span className="text-zinc-500">
                              confidence {Number(record.confidence).toFixed(2)}
                            </span>
                            <span className="font-mono text-zinc-500">
                              {record.sourceIndependenceGroup}
                            </span>
                          </div>
                          <p className="mt-2">{record.claimText}</p>
                          <p className="mt-1 text-xs text-zinc-500">{record.evaluationReason}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-xs text-zinc-500">
                      No evidence extracted from this item yet.
                    </p>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {actionError ? <p className="text-sm text-red-600">{actionError}</p> : null}

      <section className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Split story
          </h2>
          <p className="text-xs text-zinc-500">
            Move the selected news items into a new story. At least one item must stay behind.
          </p>
          <input
            value={splitTitle}
            onChange={(event) => setSplitTitle(event.target.value)}
            placeholder="New story title (optional)"
            className="w-full rounded border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
          <button
            type="button"
            disabled={selectedItemIds.length === 0 || splitMutation.isPending}
            onClick={() => splitMutation.mutate()}
            className="rounded bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {splitMutation.isPending ? "Splitting..." : `Split ${selectedItemIds.length} item(s)`}
          </button>
        </div>

        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Merge into another story
          </h2>
          <p className="text-xs text-zinc-500">
            This story&apos;s items and evidence move to the target, and this story is marked
            MERGED.
          </p>
          <input
            value={mergeTargetId}
            onChange={(event) => setMergeTargetId(event.target.value)}
            placeholder="Target story id"
            className="w-full rounded border border-zinc-300 px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
          />
          <button
            type="button"
            disabled={mergeTargetId.trim().length === 0 || mergeMutation.isPending}
            onClick={() => mergeMutation.mutate()}
            className="rounded bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {mergeMutation.isPending ? "Merging..." : "Merge story"}
          </button>
        </div>
      </section>
    </div>
  );
}
