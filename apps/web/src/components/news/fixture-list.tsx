import Link from "next/link";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/news/primitives";
import type { PublicFixture } from "@/features/public/types";
import { cn } from "@/lib/utils";

/** Statuses where a score exists and should be shown instead of a kickoff time. */
const PLAYED = new Set(["FINISHED", "AWARDED", "IN_PLAY", "PAUSED"]);

const STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Scheduled",
  TIMED: "Scheduled",
  IN_PLAY: "Live",
  PAUSED: "Half time",
  FINISHED: "Full time",
  AWARDED: "Awarded",
  POSTPONED: "Postponed",
  SUSPENDED: "Suspended",
  CANCELLED: "Cancelled",
};

export function fixtureStatusLabel(status: string): string {
  return STATUS_LABELS[status.toUpperCase()] ?? status.toLowerCase();
}

function kickoffLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  // Fixed to UTC so server and client render the same string; the suffix says so plainly
  // rather than silently showing the server's timezone.
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function TeamName({ name, slug }: { name: string; slug: string | null }) {
  if (!slug) {
    return <span>{name}</span>;
  }
  return (
    <Link href={`/clubs/${slug}`} className="hover:text-primary transition-colors">
      {name}
    </Link>
  );
}

export function FixtureRow({ fixture }: { fixture: PublicFixture }) {
  const played = PLAYED.has(fixture.status.toUpperCase());
  const hasScore = fixture.homeScore !== null && fixture.awayScore !== null;

  return (
    <li className="flex items-center justify-between gap-4 border-b py-3 last:border-b-0">
      <div className="min-w-0 space-y-1">
        <p className="truncate text-sm font-medium">
          <TeamName name={fixture.homeTeamName} slug={fixture.homeTeamSlug} />
          <span className="text-muted-foreground mx-2">v</span>
          <TeamName name={fixture.awayTeamName} slug={fixture.awayTeamSlug} />
        </p>
        <p className="text-muted-foreground font-mono text-[0.7rem]">
          {fixture.competition}
          {fixture.matchday ? ` · MD${fixture.matchday}` : ""}
          {fixture.venue ? ` · ${fixture.venue}` : ""}
        </p>
      </div>

      <div className="shrink-0 text-right">
        {played && hasScore ? (
          <p className="font-mono text-base font-semibold tabular-nums">
            {fixture.homeScore}–{fixture.awayScore}
          </p>
        ) : (
          <p className="text-muted-foreground font-mono text-[0.7rem]">
            {kickoffLabel(fixture.kickoffAt)}
          </p>
        )}
        <p
          className={cn(
            "font-mono text-[0.65rem] uppercase",
            fixture.status.toUpperCase() === "IN_PLAY" ? "text-primary" : "text-muted-foreground",
          )}
        >
          {fixtureStatusLabel(fixture.status)}
        </p>
      </div>
    </li>
  );
}

export function FixtureList({
  fixtures,
  emptyMessage,
}: {
  fixtures: PublicFixture[];
  emptyMessage: string;
}) {
  if (fixtures.length === 0) {
    return <EmptyState>{emptyMessage}</EmptyState>;
  }

  return (
    <ul>
      {fixtures.map((fixture) => (
        <FixtureRow key={fixture.id} fixture={fixture} />
      ))}
    </ul>
  );
}

/** The compact next-fixture / last-result pair on a club page. */
export function TeamFixtureStrip({
  next,
  last,
}: {
  next: PublicFixture | null;
  last: PublicFixture | null;
}) {
  // Nothing to show means the fixtures feature is off or the club has no scheduled match;
  // either way the strip disappears rather than showing an empty box.
  if (!next && !last) {
    return null;
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {last ? (
        <Card className="p-5">
          <p className="eyebrow eyebrow-muted">Last result</p>
          <ul className="mt-2">
            <FixtureRow fixture={last} />
          </ul>
        </Card>
      ) : null}
      {next ? (
        <Card className="p-5">
          <p className="eyebrow eyebrow-muted">Next fixture</p>
          <ul className="mt-2">
            <FixtureRow fixture={next} />
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
