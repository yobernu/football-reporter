"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Eye, EyeOff, Plus } from "lucide-react";
import { ActionResult, Field, PageHeader, Panel } from "@/components/admin/primitives";
import { EmptyState } from "@/components/news/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const [error, setError] = useState<string | null>(null);

  const teamsQuery = useQuery({
    queryKey: ["admin", "teams"],
    queryFn: () => apiFetch<{ teams: TeamRow[] }>("/api/v1/admin/teams"),
  });

  function failed(mutationError: Error) {
    setError(mutationError.message);
  }

  const createTeamMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/admin/teams", {
        method: "POST",
        body: JSON.stringify({ name, shortName, country }),
      }),
    onSuccess: () => {
      setError(null);
      setName("");
      setShortName("");
      void queryClient.invalidateQueries({ queryKey: ["admin", "teams"] });
    },
    onError: failed,
  });

  const toggleMutation = useMutation({
    mutationFn: (team: TeamRow) =>
      apiFetch(`/api/v1/admin/teams/${team.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isMonitored: !team.isMonitored }),
      }),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["admin", "teams"] });
    },
    onError: failed,
  });

  const addAliasMutation = useMutation({
    mutationFn: ({ teamId, alias }: { teamId: string; alias: string }) =>
      apiFetch(`/api/v1/admin/teams/${teamId}/aliases`, {
        method: "POST",
        body: JSON.stringify({ alias }),
      }),
    onSuccess: (_, vars) => {
      setError(null);
      setAliasInputs((prev) => ({ ...prev, [vars.teamId]: "" }));
      void queryClient.invalidateQueries({ queryKey: ["admin", "teams"] });
    },
    onError: failed,
  });

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    createTeamMutation.mutate();
  }

  const teams = teamsQuery.data?.teams ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Configuration"
        title="Clubs &"
        accent="aliases"
        description="Which clubs the newsroom monitors, and the names a story might call them by. Aliases are how an incoming item is matched to a club, so a missing one means missed coverage."
      />

      <div className="space-y-8">
        <ActionResult error={error} />

        <Panel title="Add a club">
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Field label="Club name" htmlFor="club-name">
              <Input
                id="club-name"
                required
                placeholder="Real Madrid"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Short code" htmlFor="club-short">
              <Input
                id="club-short"
                required
                placeholder="RMA"
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
              />
            </Field>
            <Field label="Country" htmlFor="club-country">
              <Input
                id="club-country"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              />
            </Field>
            <div className="flex items-end">
              <Button type="submit" disabled={createTeamMutation.isPending} className="w-full">
                <Plus aria-hidden />
                {createTeamMutation.isPending ? "Adding…" : "Add club"}
              </Button>
            </div>
          </form>
        </Panel>

        {teams.length === 0 && !teamsQuery.isLoading ? (
          <EmptyState>No clubs are configured yet.</EmptyState>
        ) : null}

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {teams.map((team) => (
            <div key={team.id} className="bg-card rounded-[var(--radius-card)] border p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="bg-secondary text-secondary-foreground flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-compact)] font-mono text-xs font-semibold">
                    {team.shortName}
                  </span>
                  <div>
                    <h2 className="font-semibold">{team.name}</h2>
                    <p className="text-muted-foreground text-xs">{team.country}</p>
                  </div>
                </div>

                <Button
                  variant={team.isMonitored ? "outline" : "ghost"}
                  size="sm"
                  onClick={() => toggleMutation.mutate(team)}
                >
                  {team.isMonitored ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
                  {team.isMonitored ? "Monitored" : "Paused"}
                </Button>
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {team.aliases.map((alias) => (
                  <Badge key={alias.id} variant="secondary">
                    {alias.alias}
                  </Badge>
                ))}
                {team.aliases.length === 0 ? (
                  <p className="text-muted-foreground text-xs">
                    No aliases. Items naming this club another way will not match.
                  </p>
                ) : null}
              </div>

              <div className="mt-4 flex gap-2">
                <Input
                  aria-label={`Add an alias for ${team.name}`}
                  placeholder="Add alias"
                  value={aliasInputs[team.id] ?? ""}
                  onChange={(e) =>
                    setAliasInputs((prev) => ({ ...prev, [team.id]: e.target.value }))
                  }
                />
                <Button
                  variant="outline"
                  onClick={() => {
                    const alias = (aliasInputs[team.id] ?? "").trim();
                    if (alias) {
                      addAliasMutation.mutate({ teamId: team.id, alias });
                    }
                  }}
                >
                  Add
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
