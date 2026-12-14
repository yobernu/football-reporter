import { APP_NAME, BIG_SIX_CLUBS } from "@football-reporter/core";
import { createApiClient } from "@football-reporter/eden";

export const dynamic = "force-dynamic";

async function getApiHealth() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
  try {
    const client = createApiClient(apiUrl);
    const { data, error } = await client.api.v1.health.get();
    if (error || !data) {
      return { ok: false as const, label: "API unreachable" };
    }
    return { ok: true as const, label: `API ${data.status} (${data.timestamp})` };
  } catch {
    return { ok: false as const, label: "API starting..." };
  }
}

export default async function HomePage() {
  const apiHealth = await getApiHealth();

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-8 px-6 py-16">
      <header className="space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          <span
            className={`h-2 w-2 rounded-full ${apiHealth.ok ? "bg-emerald-500" : "bg-amber-500"}`}
          />
          <span>{apiHealth.label}</span>
        </div>
        <h1 className="text-4xl font-semibold tracking-tight">{APP_NAME}</h1>
        <p className="max-w-2xl text-base text-zinc-600 dark:text-zinc-400">
          Next.js 16 + React 19 workspace is running. Phase 1 foundation will connect PostgreSQL,
          Better Auth, source ingestion, and the public editorial newsroom.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-wider text-zinc-500 uppercase">
          Monitored Premier League Big Six
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {BIG_SIX_CLUBS.map((club) => (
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
