"use client";

import { EVIDENCE_LEVELS } from "@football-reporter/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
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
    return <div className="text-sm text-zinc-500">Loading editorial policies...</div>;
  }

  if (query.isError || !query.data) {
    return (
      <p className="text-sm text-red-600">
        {query.error instanceof Error ? query.error.message : "Policies could not be loaded."}
      </p>
    );
  }

  const { policies, globalKillSwitchEngaged } = query.data;
  const reasonTooShort = killSwitchReason.trim().length < 3;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Editorial Policies</h1>
        <p className="text-sm text-zinc-500">
          These rules decide which reports may publish without a human, and the evidence each
          category needs before it can.
        </p>
      </header>

      <section
        className={`space-y-3 rounded-lg border p-5 ${
          globalKillSwitchEngaged
            ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40"
            : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
        }`}
      >
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold tracking-wide text-zinc-500 uppercase">
            Global kill switch
          </h2>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              globalKillSwitchEngaged
                ? "bg-red-600 text-white"
                : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"
            }`}
          >
            {globalKillSwitchEngaged ? "ENGAGED" : "RELEASED"}
          </span>
        </div>

        <p className="text-sm text-zinc-700 dark:text-zinc-300">
          {globalKillSwitchEngaged
            ? "Automatic publishing is stopped across every category. Editors can still publish a report manually after approving it."
            : "Automatic publishing is running. Engage the switch to stop all automated publication immediately."}
        </p>

        <label className="block space-y-1">
          <span className="text-xs text-zinc-500">
            Reason (required, recorded in the audit log)
          </span>
          <input
            value={killSwitchReason}
            onChange={(event) => setKillSwitchReason(event.target.value)}
            placeholder={
              globalKillSwitchEngaged
                ? "e.g. Upstream source issue resolved"
                : "e.g. Source feed is publishing bad data"
            }
            className="w-full max-w-xl rounded border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
          />
        </label>

        <button
          type="button"
          disabled={reasonTooShort || killSwitchMutation.isPending}
          onClick={() => killSwitchMutation.mutate(!globalKillSwitchEngaged)}
          className={`rounded px-3 py-2 text-sm font-medium text-white disabled:opacity-40 ${
            globalKillSwitchEngaged ? "bg-green-700" : "bg-red-700"
          }`}
        >
          {killSwitchMutation.isPending
            ? "Applying..."
            : globalKillSwitchEngaged
              ? "Release kill switch"
              : "Engage kill switch"}
        </button>
      </section>

      {actionError ? <p className="text-sm text-red-600">{actionError}</p> : null}
      {actionNotice ? <p className="text-sm text-green-700">{actionNotice}</p> : null}

      <section className="overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs tracking-wide text-zinc-500 uppercase dark:bg-zinc-950">
            <tr>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Minimum evidence</th>
              <th className="px-4 py-3">Automatic publishing</th>
              <th className="px-4 py-3">Manual review</th>
              <th className="px-4 py-3">Active</th>
            </tr>
          </thead>
          <tbody>
            {policies.map((policy) => (
              <tr
                key={policy.id}
                className="border-t border-zinc-200 align-middle dark:border-zinc-800"
              >
                <td className="px-4 py-3 font-medium">{policy.category}</td>
                <td className="px-4 py-3">
                  <select
                    value={policy.minimumEvidenceLevel}
                    onChange={(event) =>
                      updateMutation.mutate({
                        id: policy.id,
                        patch: { minimumEvidenceLevel: event.target.value },
                      })
                    }
                    className="rounded border border-zinc-300 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    {EVIDENCE_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {level}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={policy.automaticPublishEnabled}
                      onChange={(event) =>
                        updateMutation.mutate({
                          id: policy.id,
                          patch: { automaticPublishEnabled: event.target.checked },
                        })
                      }
                    />
                    <span className="text-xs text-zinc-500">
                      {policy.automaticPublishEnabled ? "enabled" : "disabled"}
                    </span>
                  </label>
                </td>
                <td className="px-4 py-3">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={policy.requiresManualReview}
                      onChange={(event) =>
                        updateMutation.mutate({
                          id: policy.id,
                          patch: { requiresManualReview: event.target.checked },
                        })
                      }
                    />
                    <span className="text-xs text-zinc-500">
                      {policy.requiresManualReview ? "required" : "not required"}
                    </span>
                  </label>
                </td>
                <td className="px-4 py-3">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={policy.isActive}
                      onChange={(event) =>
                        updateMutation.mutate({
                          id: policy.id,
                          patch: { isActive: event.target.checked },
                        })
                      }
                    />
                    <span className="text-xs text-zinc-500">
                      {policy.isActive ? "active" : "inactive"}
                    </span>
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {policies.length === 0 ? (
          <p className="px-4 py-6 text-sm text-zinc-500">No editorial policies are configured.</p>
        ) : null}
      </section>
    </div>
  );
}
