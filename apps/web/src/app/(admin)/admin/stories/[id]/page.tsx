"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ExternalLink, Loader2, Merge, Split } from "lucide-react";
import {
  ActionResult,
  Field,
  LoadingState,
  PageHeader,
  Panel,
  Stat,
} from "@/components/admin/primitives";
import { MonoValue, StatusBadge, Timestamp } from "@/components/admin/status";
import { Eyebrow } from "@/components/news/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
    return (
      <LoadingState>
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Loading story…
      </LoadingState>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="space-y-4">
        <ActionResult
          error={query.error instanceof Error ? query.error.message : "Story could not be loaded."}
        />
        <Button variant="outline" asChild>
          <Link href="/admin/stories">Back to stories</Link>
        </Button>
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
    <>
      <PageHeader
        eyebrow="Story"
        title={story.title}
        description={story.summary}
        backHref="/admin/stories"
        backLabel="Back to stories"
      >
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <StatusBadge kind="processing" value={story.processingStatus} />
          <StatusBadge kind="verification" value={story.verificationStatus} withIcon />
          <Badge variant="outline">{story.primaryCategory}</Badge>
          {story.transferStage ? <Badge variant="accent">{story.transferStage}</Badge> : null}
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            importance {Number(story.importanceScore).toFixed(1)}
          </span>
        </div>
      </PageHeader>

      <div className="space-y-8">
        <Panel title="Verification" description={verification.reason}>
          <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Stat label="Independent sources" value={verification.independentSourceCount} />
            <Stat label="Official source" value={verification.hasOfficialSource ? "Yes" : "No"} />
            <Stat label="Conflicts" value={verification.hasConflict ? "Yes" : "No"} />
            <Stat
              label="Auto-publish eligible"
              value={verification.autoPublishEligible ? "Yes" : "No"}
            />
          </dl>

          {verification.independentGroups.length > 0 ? (
            <p className="text-muted-foreground mt-5 text-xs">
              Independence groups:{" "}
              <MonoValue>{verification.independentGroups.join(", ")}</MonoValue>
            </p>
          ) : null}

          {entities.length > 0 ? (
            <p className="text-muted-foreground mt-1.5 text-xs">
              Clubs:{" "}
              {entities
                .map((entity) => entity.teamName ?? entity.entityId)
                .filter(Boolean)
                .join(", ")}
            </p>
          ) : null}
        </Panel>

        <section>
          <Eyebrow className="mb-4">Evidence inspector</Eyebrow>
          <div className="space-y-3">
            {newsItems.map((item) => {
              const records = evidenceByItem.get(item.id) ?? [];
              const selected = selectedItemIds.includes(item.id);

              return (
                <div
                  key={item.id}
                  className={`bg-card rounded-[var(--radius-card)] border p-4 transition-colors ${
                    selected ? "border-primary/50" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleItem(item.id)}
                      className="accent-primary mt-1 size-4 shrink-0"
                      aria-label={`Select "${item.originalTitle}" for splitting`}
                    />

                    <div className="min-w-0 flex-1">
                      <a
                        href={item.originalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-start gap-1.5 font-medium hover:underline"
                      >
                        {item.originalTitle}
                        <ExternalLink
                          className="text-muted-foreground mt-1 size-3 shrink-0"
                          aria-hidden
                        />
                      </a>

                      <p className="text-muted-foreground mt-1.5 text-xs">
                        {item.sourceName} · reliability {item.sourceReliability} ·{" "}
                        {item.relationshipType} · published {item.publishedAt ?? "unknown"}
                      </p>

                      <p className="text-muted-foreground mt-2.5 text-sm">
                        {item.permittedExcerpt}
                      </p>

                      {records.length > 0 ? (
                        <ul className="mt-4 space-y-2">
                          {records.map((record) => (
                            <li
                              key={record.id}
                              className="bg-muted/40 rounded-[var(--radius-compact)] border p-3"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge
                                  kind="verification"
                                  value={record.evidenceLevel}
                                  withIcon
                                />
                                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                                  confidence {Number(record.confidence).toFixed(2)}
                                </span>
                                <MonoValue className="text-muted-foreground">
                                  {record.sourceIndependenceGroup}
                                </MonoValue>
                              </div>
                              <p className="mt-2 text-sm">{record.claimText}</p>
                              <p className="text-muted-foreground mt-1 text-xs">
                                {record.evaluationReason}
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-muted-foreground mt-3 text-xs">
                          No evidence extracted from this item yet.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <ActionResult error={actionError} />

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel
            title="Split story"
            description="Move the selected news items into a new story. At least one item must stay behind."
          >
            <div className="space-y-3">
              <Field label="New story title (optional)" htmlFor="split-title">
                <Input
                  id="split-title"
                  value={splitTitle}
                  onChange={(event) => setSplitTitle(event.target.value)}
                  placeholder="Derived from the first item if left empty"
                />
              </Field>
              <Button
                disabled={selectedItemIds.length === 0 || splitMutation.isPending}
                onClick={() => splitMutation.mutate()}
              >
                <Split aria-hidden />
                {splitMutation.isPending
                  ? "Splitting…"
                  : `Split ${selectedItemIds.length} item${selectedItemIds.length === 1 ? "" : "s"}`}
              </Button>
            </div>
          </Panel>

          <Panel
            title="Merge into another story"
            description="This story's items and evidence move to the target, and this story is marked MERGED."
          >
            <div className="space-y-3">
              <Field label="Target story id" htmlFor="merge-target">
                <Input
                  id="merge-target"
                  value={mergeTargetId}
                  onChange={(event) => setMergeTargetId(event.target.value)}
                  placeholder="uuid"
                  className="font-mono text-xs"
                />
              </Field>
              <Button
                disabled={mergeTargetId.trim().length === 0 || mergeMutation.isPending}
                onClick={() => mergeMutation.mutate()}
              >
                <Merge aria-hidden />
                {mergeMutation.isPending ? "Merging…" : "Merge story"}
              </Button>
            </div>
          </Panel>
        </div>

        <p className="text-muted-foreground text-xs">
          First seen <Timestamp value={story.firstSeenAt} /> · updated{" "}
          <Timestamp value={story.lastUpdatedAt} />
        </p>
      </div>
    </>
  );
}
