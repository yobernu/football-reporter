"use client";

import { EVIDENCE_LEVELS } from "@football-reporter/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2, OctagonX, ShieldCheck } from "lucide-react";
import { Cell, DataTable, EmptyRow, Row } from "@/components/admin/data-table";
import { ActionResult, Field, LoadingState, PageHeader } from "@/components/admin/primitives";
import { Eyebrow } from "@/components/news/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { apiFetch } from "../../../../lib/api-client";

interface EditorialPolicy {
  id: string;
  category: string;
  minimumEvidenceLevel: string;
  automaticPublishEnabled: boolean;
  requiresManualReview: boolean;
  globalKillSwitch: boolean;
  isActive: boolean;
  updatedAt: string;
}

interface PoliciesResponse {
  policies: EditorialPolicy[];
  globalKillSwitchEngaged: boolean;
}

type PolicyPatch = Partial<
  Pick<
    EditorialPolicy,
    "minimumEvidenceLevel" | "automaticPublishEnabled" | "requiresManualReview" | "isActive"
  >
>;

/** A checkbox whose on/off state is spelled out, so a glance is never ambiguous. */
function PolicyToggle({
  checked,
  onChange,
  onLabel,
  offLabel,
  describedBy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  onLabel: string;
  offLabel: string;
  describedBy: string;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        checked={checked}
        aria-label={describedBy}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-primary size-4"
      />
      <span className={cn("text-xs", checked ? "font-medium" : "text-muted-foreground")}>
        {checked ? onLabel : offLabel}
      </span>
    </label>
  );
}

export default function AdminPoliciesPage() {
  const queryClient = useQueryClient();
  const [killSwitchReason, setKillSwitchReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "policies"],
    queryFn: () => apiFetch<PoliciesResponse>("/api/v1/admin/policies"),
  });

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["admin", "policies"] });
  }

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: PolicyPatch }) =>
      apiFetch(`/api/v1/admin/policies/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: async () => {
      setActionError(null);
      setActionNotice("Policy updated.");
      await refresh();
    },
    onError: (error: Error) => {
      setActionNotice(null);
      setActionError(error.message);
    },
  });

  const killSwitchMutation = useMutation({
    mutationFn: (engaged: boolean) =>
      apiFetch("/api/v1/admin/policies/kill-switch", {
        method: "POST",
        body: JSON.stringify({ engaged, reason: killSwitchReason.trim() }),
      }),
    onSuccess: async (_data, engaged) => {
      setActionError(null);
      setActionNotice(
        engaged
          ? "Kill switch engaged. Automatic publishing is stopped for every category."
          : "Kill switch released. Automatic publishing follows the per-category policies again.",
      );
      setKillSwitchReason("");
      await refresh();
    },
    onError: (error: Error) => {
      setActionNotice(null);
      setActionError(error.message);
    },
  });

  if (query.isLoading) {
    return (
      <LoadingState>
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Loading editorial policies…
      </LoadingState>
    );
  }

  if (query.isError || !query.data) {
    return (
      <ActionResult
        error={query.error instanceof Error ? query.error.message : "Policies could not be loaded."}
      />
    );
  }

  const { policies, globalKillSwitchEngaged } = query.data;
  const reasonTooShort = killSwitchReason.trim().length < 3;

  return (
    <>
      <PageHeader
        eyebrow="Editorial"
        title="Publishing"
        accent="policy"
        description="These rules decide which reports may publish without a human, and how much evidence each category needs before they can."
      />

      <div className="space-y-8">
        <section
          className={cn(
            "rounded-[var(--radius-card)] border p-5",
            globalKillSwitchEngaged ? "border-destructive/40 bg-destructive/8" : "bg-card",
          )}
        >
          <div className="flex flex-wrap items-center gap-3">
            <Eyebrow className={globalKillSwitchEngaged ? "text-destructive" : undefined}>
              Global kill switch
            </Eyebrow>
            <Badge variant={globalKillSwitchEngaged ? "destructive" : "success"}>
              {globalKillSwitchEngaged ? <OctagonX aria-hidden /> : <ShieldCheck aria-hidden />}
              {globalKillSwitchEngaged ? "engaged" : "released"}
            </Badge>
          </div>

          <p className="mt-3 max-w-2xl text-sm">
            {globalKillSwitchEngaged
              ? "Automatic publishing is stopped across every category. Editors can still publish a report manually after approving it."
              : "Automatic publishing is running. Engage the switch to stop all automated publication immediately."}
          </p>

          <div className="mt-4 flex flex-wrap items-end gap-3">
            <Field
              label="Reason (required, recorded in the audit log)"
              htmlFor="kill-switch-reason"
              className="w-full max-w-xl"
            >
              <Input
                id="kill-switch-reason"
                value={killSwitchReason}
                onChange={(event) => setKillSwitchReason(event.target.value)}
                placeholder={
                  globalKillSwitchEngaged
                    ? "e.g. Upstream source issue resolved"
                    : "e.g. Source feed is publishing bad data"
                }
              />
            </Field>

            <Button
              type="button"
              variant={globalKillSwitchEngaged ? "default" : "destructive"}
              disabled={reasonTooShort || killSwitchMutation.isPending}
              onClick={() => killSwitchMutation.mutate(!globalKillSwitchEngaged)}
            >
              {killSwitchMutation.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : null}
              {killSwitchMutation.isPending
                ? "Applying…"
                : globalKillSwitchEngaged
                  ? "Release kill switch"
                  : "Engage kill switch"}
            </Button>
          </div>
        </section>

        <ActionResult error={actionError} notice={actionNotice} />

        <DataTable
          columns={[
            "Category",
            "Minimum evidence",
            "Automatic publishing",
            "Manual review",
            "Active",
          ]}
        >
          {policies.map((policy) => (
            <Row key={policy.id}>
              <Cell className="font-medium">{policy.category}</Cell>
              <Cell>
                <Select
                  aria-label={`Minimum evidence for ${policy.category}`}
                  value={policy.minimumEvidenceLevel}
                  className="w-36"
                  onChange={(event) =>
                    updateMutation.mutate({
                      id: policy.id,
                      patch: { minimumEvidenceLevel: event.target.value },
                    })
                  }
                >
                  {EVIDENCE_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </Select>
              </Cell>
              <Cell>
                <PolicyToggle
                  checked={policy.automaticPublishEnabled}
                  describedBy={`Automatic publishing for ${policy.category}`}
                  onLabel="enabled"
                  offLabel="disabled"
                  onChange={(next) =>
                    updateMutation.mutate({
                      id: policy.id,
                      patch: { automaticPublishEnabled: next },
                    })
                  }
                />
              </Cell>
              <Cell>
                <PolicyToggle
                  checked={policy.requiresManualReview}
                  describedBy={`Manual review for ${policy.category}`}
                  onLabel="required"
                  offLabel="not required"
                  onChange={(next) =>
                    updateMutation.mutate({
                      id: policy.id,
                      patch: { requiresManualReview: next },
                    })
                  }
                />
              </Cell>
              <Cell>
                <PolicyToggle
                  checked={policy.isActive}
                  describedBy={`Policy active for ${policy.category}`}
                  onLabel="active"
                  offLabel="inactive"
                  onChange={(next) =>
                    updateMutation.mutate({ id: policy.id, patch: { isActive: next } })
                  }
                />
              </Cell>
            </Row>
          ))}

          {policies.length === 0 ? (
            <EmptyRow colSpan={5}>No editorial policies are configured.</EmptyRow>
          ) : null}
        </DataTable>
      </div>
    </>
  );
}
