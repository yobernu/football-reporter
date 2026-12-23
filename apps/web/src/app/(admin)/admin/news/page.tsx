"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Cell, DataTable, EmptyRow, Pager, Row } from "@/components/admin/data-table";
import { PageHeader } from "@/components/admin/primitives";
import { StatusBadge, Timestamp } from "@/components/admin/status";
import { Badge } from "@/components/ui/badge";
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

const PAGE_SIZE = 20;

export default function AdminIncomingNewsPage() {
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ["admin", "news-items", page],
    queryFn: () =>
      apiFetch<NewsItemsResponse>(`/api/v1/admin/news-items?page=${page}&pageSize=${PAGE_SIZE}`),
  });

  const items = query.data?.items ?? [];
  const total = query.data?.pagination.total ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Ingestion"
        title="Incoming"
        accent="news items"
        description={`Normalized items collected from active sources, with their deduplication state. ${total} in total.`}
      />

      <DataTable columns={["Item", "Source", "Status", "Collected (UTC)"]}>
        {items.map((item) => (
          <Row key={item.id}>
            <Cell className="max-w-xl">
              <a
                href={item.originalUrl}
                target="_blank"
                rel="noreferrer"
                className="group inline-flex items-start gap-1.5 font-medium hover:underline"
              >
                {item.originalTitle}
                <ExternalLink className="text-muted-foreground mt-1 size-3 shrink-0" aria-hidden />
              </a>
              <p className="text-muted-foreground mt-1 line-clamp-2 text-xs">
                {item.permittedExcerpt}
              </p>
            </Cell>
            <Cell className="text-sm">{item.sourceName ?? "—"}</Cell>
            <Cell>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge kind="processing" value={item.processingStatus} />
                {item.isDuplicate ? <Badge variant="warning">duplicate</Badge> : null}
              </div>
            </Cell>
            <Cell>
              <Timestamp value={item.collectedAt} />
            </Cell>
          </Row>
        ))}

        {!query.isLoading && items.length === 0 ? (
          <EmptyRow colSpan={4}>
            No collected news items yet. Add a source and trigger collection.
          </EmptyRow>
        ) : null}
      </DataTable>

      <Pager page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
    </>
  );
}
