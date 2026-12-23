"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2, Save, XCircle } from "lucide-react";
import {
  ActionResult,
  Callout,
  Field,
  LoadingState,
  PageHeader,
  Panel,
} from "@/components/admin/primitives";
import { ReportPublishingPanel } from "@/components/admin/report-publishing-panel";
import { MonoValue, StatusBadge, Timestamp } from "@/components/admin/status";
import { Eyebrow } from "@/components/news/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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

  function failed(error: Error) {
    setActionNotice(null);
    setActionError(error.message);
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
    onError: failed,
  });

  const approveMutation = useMutation({
    mutationFn: () => apiFetch(`/api/v1/admin/reports/${reportId}/approve`, { method: "POST" }),
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("Approved and queued for publishing.");
      await refresh();
    },
    onError: failed,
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
    onError: failed,
  });

  if (query.isLoading) {
    return (
      <LoadingState>
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Loading report…
      </LoadingState>
    );
  }

  if (query.isError || !query.data || !report) {
    return (
      <div className="space-y-4">
        <ActionResult
          error={query.error instanceof Error ? query.error.message : "Report could not be loaded."}
        />
        <Button variant="outline" asChild>
          <Link href="/admin/reports">Back to the review queue</Link>
        </Button>
      </div>
    );
  }

  const { story, sources, revisions, validation } = query.data;
  const errors = validation.findings.filter((item) => item.severity === "error");
  const warnings = validation.findings.filter((item) => item.severity === "warning");
  const isTerminal = TERMINAL_STATUSES.has(report.editorialStatus);

  return (
    <>
      <PageHeader
        eyebrow="Report"
        title={report.title}
        backHref="/admin/reports"
        backLabel="Back to the review queue"
      >
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <StatusBadge kind="editorial" value={report.editorialStatus} withIcon />
          <StatusBadge kind="confirmation" value={report.confirmationStatus} />
          <StatusBadge kind="verification" value={story.verificationStatus} withIcon />
          <Badge variant="outline">{report.primaryCategory}</Badge>
          <span className="text-muted-foreground text-xs">
            {report.generatedBy}
            {report.modelName ? ` · ${report.modelName}` : ""}
            {report.promptVersion ? ` · prompt ${report.promptVersion}` : ""}
          </span>
          <Link
            href={`/admin/stories/${story.id}`}
            className="text-muted-foreground hover:text-foreground text-xs underline transition-colors"
          >
            View story
          </Link>
        </div>

        {report.rejectionReason ? (
          <Callout tone="danger" className="mt-4">
            Rejected: {report.rejectionReason}
          </Callout>
        ) : null}
      </PageHeader>

      <div className="space-y-8">
        <Panel
          title="Editorial validation"
          tone={errors.length > 0 ? "danger" : warnings.length > 0 ? "warning" : "default"}
        >
          <p className="text-sm">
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
                  className="border-destructive/30 bg-destructive/8 rounded-[var(--radius-compact)] border p-3"
                >
                  <MonoValue className="text-destructive">{item.code}</MonoValue>
                  <p className="mt-1.5 text-sm">{item.message}</p>
                  {item.quote ? (
                    <p className="text-muted-foreground mt-1.5 text-xs italic">
                      &ldquo;{item.quote}&rdquo;
                    </p>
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
                  className="border-warning/35 bg-warning/8 rounded-[var(--radius-compact)] border p-3"
                >
                  <MonoValue className="text-warning">{item.code}</MonoValue>
                  <p className="mt-1.5 text-sm">{item.message}</p>
                </li>
              ))}
            </ul>
          ) : null}

          {validation.findings.length === 0 ? (
            <p className="text-success mt-3 flex items-center gap-1.5 text-sm">
              <CheckCircle2 className="size-4" aria-hidden />
              No findings.
            </p>
          ) : null}
        </Panel>

        <div className="grid gap-5 xl:grid-cols-2">
          <Panel title="Draft">
            <div className="space-y-4">
              <Field label="Headline" htmlFor="report-title">
                <Input
                  id="report-title"
                  value={title}
                  disabled={isTerminal}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </Field>

              <Field label="Summary" htmlFor="report-summary">
                <Textarea
                  id="report-summary"
                  value={summary}
                  disabled={isTerminal}
                  rows={3}
                  onChange={(event) => setSummary(event.target.value)}
                />
              </Field>

              <Field label="Body" htmlFor="report-body">
                <Textarea
                  id="report-body"
                  value={body}
                  disabled={isTerminal}
                  rows={16}
                  onChange={(event) => setBody(event.target.value)}
                  className="font-mono text-xs"
                />
              </Field>

              <Field label="Reason for this edit (required)" htmlFor="revision-reason">
                <Input
                  id="revision-reason"
                  value={revisionReason}
                  disabled={isTerminal}
                  onChange={(event) => setRevisionReason(event.target.value)}
                  placeholder="e.g. Tightened the headline wording"
                />
              </Field>

              <Button
                disabled={isTerminal || revisionReason.trim().length < 3 || saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                <Save aria-hidden />
                {saveMutation.isPending ? "Saving…" : "Save revision"}
              </Button>
            </div>
          </Panel>

          <section>
            <Eyebrow className="mb-4">Cited evidence ({sources.length})</Eyebrow>

            <div className="space-y-3">
              {sources.map((source) => (
                <div key={source.id} className="bg-card rounded-[var(--radius-card)] border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge kind="verification" value={source.evidenceLevel} withIcon />
                    <span className="text-muted-foreground text-xs">
                      {source.sourceName} · {source.sourceReliability}
                    </span>
                    <MonoValue className="text-muted-foreground">
                      {source.sourceIndependenceGroup}
                    </MonoValue>
                  </div>

                  <p className="mt-2.5 text-sm font-medium">{source.claimText}</p>
                  <p className="text-muted-foreground mt-1 text-xs">{source.evaluationReason}</p>

                  <a
                    href={source.originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-start gap-1.5 text-xs underline"
                  >
                    {source.originalTitle}
                    <ExternalLink className="mt-0.5 size-3 shrink-0" aria-hidden />
                  </a>

                  <p className="text-muted-foreground mt-1.5 text-xs">{source.permittedExcerpt}</p>
                </div>
              ))}

              {sources.length === 0 ? (
                <Callout tone="danger">
                  This report cites no evidence and can never be published.
                </Callout>
              ) : null}
            </div>
          </section>
        </div>

        <ActionResult error={actionError} notice={actionNotice} />

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel
            title="Approve"
            description="Moves the report to READY_TO_PUBLISH. Validation runs again first, and integrity errors cannot be overridden."
          >
            <Button
              disabled={isTerminal || !validation.approvable || approveMutation.isPending}
              onClick={() => approveMutation.mutate()}
            >
              <CheckCircle2 aria-hidden />
              {approveMutation.isPending ? "Approving…" : "Approve & queue for publishing"}
            </Button>
          </Panel>

          <Panel title="Reject" tone="danger">
            <div className="space-y-3">
              <Field label="Reason (required)" htmlFor="rejection-reason">
                <Input
                  id="rejection-reason"
                  value={rejectionReason}
                  disabled={isTerminal}
                  onChange={(event) => setRejectionReason(event.target.value)}
                />
              </Field>
              <Button
                variant="destructive"
                disabled={
                  isTerminal || rejectionReason.trim().length < 3 || rejectMutation.isPending
                }
                onClick={() => rejectMutation.mutate()}
              >
                <XCircle aria-hidden />
                {rejectMutation.isPending ? "Rejecting…" : "Reject report"}
              </Button>
            </div>
          </Panel>
        </div>

        <ReportPublishingPanel
          reportId={report.id}
          editorialStatus={report.editorialStatus}
          publicationStatus={report.publicationStatus}
          approvable={validation.approvable}
          currentBody={report.body}
          onDone={refresh}
        />

        {revisions.length > 0 ? (
          <Panel title="Revision history">
            <ul className="space-y-4">
              {revisions.map((revision) => (
                <li key={revision.id} className="border-border border-l-2 pl-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Timestamp value={revision.createdAt} />
                    <Badge variant="secondary">{revision.revisionType}</Badge>
                  </div>
                  <p className="mt-1.5 text-sm">{revision.revisionReason}</p>
                  <p className="text-muted-foreground mt-1 text-xs">
                    Previous headline: {revision.title}
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
    </>
  );
}
