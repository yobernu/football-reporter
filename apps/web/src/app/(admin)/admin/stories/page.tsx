"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Cell, DataTable, EmptyRow, Pager, Row } from "@/components/admin/data-table";
import { Field, PageHeader, Toolbar } from "@/components/admin/primitives";
import { StatusBadge, Timestamp } from "@/components/admin/status";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/input";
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
    <>
      <PageHeader
        eyebrow="Pipeline"
        title="Stories"
        accent="in progress"
        description={`Grouped news items with the evidence level their sources support. ${total} match these filters.`}
      />

      <Toolbar>
        <Field label="Processing" htmlFor="processing-filter" className="w-48">
          <Select
            id="processing-filter"
            value={processingStatus}
            onChange={(event) => {
              setProcessingStatus(event.target.value);
              setPage(1);
            }}
          >
            {PROCESSING_STATUSES.map((status) => (
              <option key={status || "all"} value={status}>
                {status || "All"}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Verification" htmlFor="verification-filter" className="w-48">
          <Select
            id="verification-filter"
            value={verificationStatus}
            onChange={(event) => {
              setVerificationStatus(event.target.value);
              setPage(1);
            }}
          >
            {VERIFICATION_STATUSES.map((status) => (
              <option key={status || "all"} value={status}>
                {status || "All"}
              </option>
            ))}
          </Select>
        </Field>
      </Toolbar>

      <DataTable
        columns={["Story", "Category", "Evidence", "Status", "Importance", "Items / evidence"]}
      >
        {stories.map((story) => (
          <Row key={story.id}>
            <Cell className="max-w-md">
              <Link href={`/admin/stories/${story.id}`} className="font-medium hover:underline">
                {story.title}
              </Link>
              <p className="text-muted-foreground mt-1 text-xs">
                Updated <Timestamp value={story.lastUpdatedAt} />
              </p>
            </Cell>
            <Cell>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">{story.primaryCategory}</Badge>
                {story.transferStage ? <Badge variant="accent">{story.transferStage}</Badge> : null}
              </div>
            </Cell>
            <Cell>
              <StatusBadge kind="verification" value={story.verificationStatus} withIcon />
            </Cell>
            <Cell>
              <StatusBadge kind="processing" value={story.processingStatus} />
            </Cell>
            <Cell className="font-mono text-xs tabular-nums">
              {Number(story.importanceScore).toFixed(1)}
            </Cell>
            <Cell className="text-muted-foreground font-mono text-xs tabular-nums">
              {story.newsItemCount} / {story.evidenceCount}
            </Cell>
          </Row>
        ))}

        {!query.isLoading && stories.length === 0 ? (
          <EmptyRow colSpan={6}>
            No stories match. Collect and classify news items to create stories.
          </EmptyRow>
        ) : null}
      </DataTable>

      <Pager page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
    </>
  );
}
