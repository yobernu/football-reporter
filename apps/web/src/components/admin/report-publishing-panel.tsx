"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ExternalLink, Globe, PencilLine, Undo2 } from "lucide-react";
import { ActionResult, Callout, Field, Panel } from "@/components/admin/primitives";
import { StatusBadge, Timestamp } from "@/components/admin/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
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
    <Panel
      title="Publishing"
      actions={<StatusBadge kind="editorial" value={publicationStatus} withIcon />}
    >
      <div className="space-y-5">
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {publication ? (
            <>
              <span>website: {publication.status}</span>
              {publication.publishedAt ? (
                <span>
                  published <Timestamp value={publication.publishedAt} />
                </span>
              ) : null}
              {publication.unpublishedAt ? (
                <span>
                  unpublished <Timestamp value={publication.unpublishedAt} />
                </span>
              ) : null}
            </>
          ) : (
            <span>Never published.</span>
          )}
        </div>

        {publication?.publicUrl && publication.status === "PUBLISHED" ? (
          <Button variant="outline" size="sm" asChild>
            <a href={publication.publicUrl} target="_blank" rel="noreferrer">
              View the live article
              <ExternalLink aria-hidden />
            </a>
          </Button>
        ) : null}

        {publication?.errorMessage ? (
          <Callout tone="danger">Last publish attempt failed: {publication.errorMessage}</Callout>
        ) : null}

        <ActionResult error={error} notice={notice} />

        {canPublish ? (
          <>
            <Separator />
            <div className="space-y-2.5">
              <h3 className="text-sm font-medium">Publish now</h3>
              <p className="text-muted-foreground text-xs">
                Queues this approved report for immediate publication. Eligibility is checked again
                at publish time, and the kill switch does not block a manual publication.
              </p>
              <Button disabled={publishMutation.isPending} onClick={() => publishMutation.mutate()}>
                <Globe aria-hidden />
                {publishMutation.isPending ? "Queueing…" : "Publish to the website"}
              </Button>
            </div>
          </>
        ) : null}

        {isLive ? (
          <>
            <Separator />
            <div className="space-y-3">
              <h3 className="text-sm font-medium">Issue a correction</h3>
              <p className="text-muted-foreground text-xs">
                The article stays live. The reason below is published on the article as a correction
                notice, and the text readers saw is kept in the revision history.
              </p>

              <Field label="Correction reason (published)" htmlFor="correction-reason">
                <Input
                  id="correction-reason"
                  value={correctionReason}
                  onChange={(event) => setCorrectionReason(event.target.value)}
                  placeholder="e.g. The reported fee was corrected from £40m to £30m"
                />
              </Field>

              <Field
                label="Corrected body"
                htmlFor="corrected-body"
                hint={bodyChanged ? undefined : "Change the body text to issue a correction."}
              >
                <Textarea
                  id="corrected-body"
                  value={correctedBody}
                  rows={10}
                  onChange={(event) => setCorrectedBody(event.target.value)}
                  className="font-mono text-xs"
                />
              </Field>

              <Button
                disabled={
                  correctionReason.trim().length < 3 || !bodyChanged || correctMutation.isPending
                }
                onClick={() => correctMutation.mutate()}
              >
                <PencilLine aria-hidden />
                {correctMutation.isPending ? "Queueing…" : "Publish correction"}
              </Button>
            </div>

            <Separator />
            <div className="space-y-3">
              <h3 className="text-destructive text-sm font-medium">Retract this article</h3>
              <p className="text-muted-foreground text-xs">
                Removes the article from the public site immediately. Use this when the story should
                not have run at all; use a correction when the story stands but a detail was wrong.
              </p>

              <Field label="Retraction reason (required)" htmlFor="retraction-reason">
                <Input
                  id="retraction-reason"
                  value={retractionReason}
                  onChange={(event) => setRetractionReason(event.target.value)}
                />
              </Field>

              <Button
                variant="destructive"
                disabled={retractionReason.trim().length < 3 || retractMutation.isPending}
                onClick={() => retractMutation.mutate()}
              >
                <Undo2 aria-hidden />
                {retractMutation.isPending ? "Retracting…" : "Retract and unpublish"}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
