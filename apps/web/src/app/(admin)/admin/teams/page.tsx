"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { apiFetch } from "../../../../lib/api-client";

interface TeamRow {
  id: string;
  name: string;
  slug: string;
  shortName: string;
  country: string;
  isMonitored: boolean;
  aliases: Array<{ id: string; alias: string }>;
}

export default function AdminTeamsPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [country, setCountry] = useState("England");
  const [aliasInputs, setAliasInputs] = useState<Record<string, string>>({});

  const teamsQuery = useQuery({
    queryKey: ["admin", "teams"],
    queryFn: () => apiFetch<{ teams: TeamRow[] }>("/api/v1/admin/teams"),
  });

  const createTeamMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/admin/teams", {
        method: "POST",
        body: JSON.stringify({ name, shortName, country }),
      }),
    onSuccess: () => {
      setName("");
      setShortName("");
      void queryClient.invalidateQueries({ queryKey: ["admin", "teams"] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (team: TeamRow) =>
      apiFetch(`/api/v1/admin/teams/${team.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isMonitored: !team.isMonitored }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "teams"] });
    },
  });

  const addAliasMutation = useMutation({
    mutationFn: ({ teamId, alias }: { teamId: string; alias: string }) =>
      apiFetch(`/api/v1/admin/teams/${teamId}/aliases`, {
        method: "POST",
        body: JSON.stringify({ alias }),
      }),
    onSuccess: (_, vars) => {
      setAliasInputs((prev) => ({ ...prev, [vars.teamId]: "" }));
      void queryClient.invalidateQueries({ queryKey: ["admin", "teams"] });
    },
  });

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    createTeamMutation.mutate();
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Monitored Teams &amp; Aliases</h1>
        <p className="text-sm text-zinc-500">
          Configure monitored football clubs and entity-matching aliases without code changes.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="flex flex-wrap gap-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <input
          required
          placeholder="Club Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        <input
          required
          placeholder="Short Code (e.g. RMA)"
          value={shortName}
          onChange={(e) => setShortName(e.target.value)}
          className="w-36 rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        <input
          required
          placeholder="Country"
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="w-40 rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        <button
          type="submit"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Add Club
        </button>
      </form>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {(teamsQuery.data?.teams ?? []).map((team) => (
          <div
            key={team.id}
            className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-zinc-500">{team.shortName}</span>
                <h2 className="text-base font-semibold">{team.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => toggleMutation.mutate(team)}
                className="rounded border border-zinc-300 px-3 py-1 text-xs font-medium dark:border-zinc-700"
              >
                {team.isMonitored ? "Monitored" : "Paused"}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {team.aliases.map((alias) => (
                <span
                  key={alias.id}
                  className="rounded bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800"
                >
                  {alias.alias}
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                placeholder="Add alias"
                value={aliasInputs[team.id] ?? ""}
                onChange={(e) => setAliasInputs((prev) => ({ ...prev, [team.id]: e.target.value }))}
                className="flex-1 rounded border border-zinc-300 bg-transparent px-2.5 py-1 text-xs dark:border-zinc-700"
              />
              <button
                type="button"
                onClick={() => {
                  const alias = (aliasInputs[team.id] ?? "").trim();
                  if (alias) {
                    addAliasMutation.mutate({ teamId: team.id, alias });
                  }
                }}
                className="rounded border border-zinc-300 px-3 py-1 text-xs font-medium dark:border-zinc-700"
              >
                Add Alias
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
