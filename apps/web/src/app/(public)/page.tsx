import { APP_NAME, BIG_SIX_CLUBS } from "@football-reporter/core";
import Link from "next/link";
import { API_BASE_URL, getBrowserApiClient } from "../../lib/api-client";

export const dynamic = "force-dynamic";

function formatTimestamp(value: unknown): string | null {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return typeof value === "string" ? value : null;
}

async function getPublicBootstrap() {
  try {
    const client = getBrowserApiClient();
    const [{ data: health }, { data: teams }] = await Promise.all([
      client.api.v1.health.get(),
      client.api.v1.teams.get(),
    ]);
    return {
      apiOnline: health?.status === "ok",
      apiTimestamp: formatTimestamp(health?.timestamp),
      teams: teams?.teams ?? BIG_SIX_CLUBS,
    };
  } catch {
    return {
      apiOnline: false,
      apiTimestamp: null,
      teams: BIG_SIX_CLUBS,
    };
  }
}

export default async function HomePage() {
  const { apiOnline, apiTimestamp, teams } = await getPublicBootstrap();

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-10 px-6 py-12">
      <nav className="flex items-center justify-between border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <span className="text-lg font-bold tracking-tight">{APP_NAME}</span>
        <div className="flex items-center gap-4 text-sm">
          <span className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium dark:border-zinc-800 dark:bg-zinc-900">
            <span
              className={`h-2 w-2 rounded-full ${apiOnline ? "bg-emerald-500" : "bg-amber-500"}`}
            />
            {apiOnline ? `API Online (${API_BASE_URL})` : "API Offline"}
          </span>
          <Link
            href="/admin"
            className="rounded-md bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            Editorial Console
          </Link>
        </div>
      </nav>

      <header className="space-y-3">
        <h1 className="text-4xl font-semibold tracking-tight">
          Premier League Big Six &amp; Global Football Newsroom
        </h1>
        <p className="max-w-2xl text-base text-zinc-600 dark:text-zinc-400">
          Phase 1 &amp; Phase 2 foundation active: PostgreSQL persistence, Better Auth admin
          sessions, RSS/REST source ingestion, normalization, and deduplication are wired.
        </p>
        {apiTimestamp ? (
          <p className="text-xs text-zinc-500">Last API heartbeat (UTC): {apiTimestamp}</p>
        ) : null}
      </header>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-wider text-zinc-500 uppercase">
          Monitored Clubs
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {teams.map((club) => (
            <div
              key={club.slug}
              className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="text-xs font-semibold text-zinc-500">{club.shortName}</div>
              <div className="mt-1 text-sm font-medium">{club.name}</div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
