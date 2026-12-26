"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Download, Image, ImageOff, PauseCircle, PlayCircle, ScrollText, X } from "lucide-react";
import { Cell, DataTable, EmptyRow, Row } from "@/components/admin/data-table";
import { ActionResult, Field, PageHeader, Panel } from "@/components/admin/primitives";
import { MonoValue, StatusBadge, Timestamp } from "@/components/admin/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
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
  imageUseAllowed: boolean;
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

  const imageUseMutation = useMutation({
    mutationFn: (source: SourceRow) =>
      apiFetch(`/api/v1/admin/sources/${source.id}`, {
        method: "PATCH",
        body: JSON.stringify({ imageUseAllowed: !source.imageUseAllowed }),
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

  const sources = sourcesQuery.data?.sources ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Configuration"
        title="News"
        accent="sources"
        description="Permitted RSS, Atom, official feed and REST API sources. Only feeds that publish openly — never anything behind a paywall, a login or a CAPTCHA."
      />

      <div className="space-y-8">
        <Panel
          title="Add a source"
          description="The feed is fetched on the collection interval and every item is sanitized before it is stored."
        >
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Name" htmlFor="source-name">
              <Input
                id="source-name"
                required
                placeholder="BBC Sport Football"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>

            <Field label="Base URL" htmlFor="source-base-url">
              <Input
                id="source-base-url"
                required
                type="url"
                placeholder="https://www.bbc.co.uk"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </Field>

            <Field label="Feed or API URL" htmlFor="source-endpoint">
              <Input
                id="source-endpoint"
                required
                type="url"
                placeholder="https://feeds.bbci.co.uk/sport/football/rss.xml"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
              />
            </Field>

            <Field label="Type" htmlFor="source-type">
              <Select
                id="source-type"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
              >
                <option value="rss">RSS</option>
                <option value="atom">Atom</option>
                <option value="official_feed">Official feed</option>
                <option value="rest_api">REST API</option>
              </Select>
            </Field>

            <Field
              label="Reliability"
              htmlFor="source-reliability"
              hint="Feeds into how strongly a claim from this source can be worded."
            >
              <Select
                id="source-reliability"
                value={reliabilityLevel}
                onChange={(e) => setReliabilityLevel(e.target.value)}
              >
                <option value="official">Official</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </Select>
            </Field>

            <Field label="Licence" htmlFor="source-license">
              <Input
                id="source-license"
                required
                placeholder="public_rss"
                value={licenseType}
                onChange={(e) => setLicenseType(e.target.value)}
              />
            </Field>

            <div className="sm:col-span-3">
              <ActionResult error={formError} />
            </div>

            <div className="sm:col-span-3">
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Adding…" : "Add source"}
              </Button>
            </div>
          </form>
        </Panel>

        <DataTable
          columns={["Source", "Type", "Reliability", "State", "Last success (UTC)", "Actions"]}
        >
          {sources.map((source) => (
            <Row key={source.id}>
              <Cell className="max-w-sm">
                <div className="font-medium">{source.name}</div>
                <div className="text-muted-foreground mt-0.5 truncate text-xs">
                  {source.endpointUrl}
                </div>
              </Cell>
              <Cell>
                <MonoValue>{source.sourceType}</MonoValue>
              </Cell>
              <Cell>
                <StatusBadge kind="verification" value={source.reliabilityLevel} />
              </Cell>
              <Cell>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={source.isActive ? "success" : "secondary"}>
                    {source.isActive ? "active" : "paused"}
                  </Badge>
                  {source.imageUseAllowed ? <Badge variant="secondary">images</Badge> : null}
                </div>
              </Cell>
              <Cell>
                <Timestamp value={source.lastSuccessAt} />
              </Cell>
              <Cell>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => collectMutation.mutate(source.id)}
                  >
                    <Download aria-hidden />
                    Collect
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => toggleMutation.mutate(source)}>
                    {source.isActive ? <PauseCircle aria-hidden /> : <PlayCircle aria-hidden />}
                    {source.isActive ? "Pause" : "Activate"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => imageUseMutation.mutate(source)}
                    // A public feed does not license the photography inside it. Only turn this
                    // on for a source whose image rights you have actually established.
                    title={
                      source.imageUseAllowed
                        ? "Stop using this publisher's images"
                        : "Allow this publisher's images (rights must be established first)"
                    }
                  >
                    {source.imageUseAllowed ? <ImageOff aria-hidden /> : <Image aria-hidden />}
                    {source.imageUseAllowed ? "Block images" : "Allow images"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setSelectedSourceId((current) => (current === source.id ? null : source.id))
                    }
                  >
                    <ScrollText aria-hidden />
                    Logs
                  </Button>
                </div>
              </Cell>
            </Row>
          ))}

          {!sourcesQuery.isLoading && sources.length === 0 ? (
            <EmptyRow colSpan={6}>
              No sources configured. Nothing is collected until you add one.
            </EmptyRow>
          ) : null}
        </DataTable>

        {selectedSourceId && detailQuery.data ? (
          <Panel
            title={`Fetch logs — ${detailQuery.data.source.name}`}
            actions={
              <Button variant="ghost" size="sm" onClick={() => setSelectedSourceId(null)}>
                <X aria-hidden />
                Close
              </Button>
            }
          >
            <ul className="divide-border divide-y text-sm">
              {detailQuery.data.fetchLogs.map((log) => (
                <li key={log.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <StatusBadge kind="processing" value={log.status} />
                  <Timestamp value={log.startedAt} />
                  <span className="text-muted-foreground font-mono text-xs tabular-nums">
                    found {log.itemsFound} · created {log.itemsCreated}
                  </span>
                  {log.errorMessage ? (
                    <span className="text-destructive text-xs">{log.errorMessage}</span>
                  ) : null}
                </li>
              ))}
              {detailQuery.data.fetchLogs.length === 0 ? (
                <li className="text-muted-foreground py-3 text-sm">
                  This source has never been fetched.
                </li>
              ) : null}
            </ul>
          </Panel>
        ) : null}
      </div>
    </>
  );
}
