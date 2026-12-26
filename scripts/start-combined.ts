/**
 * Runs the API and the worker in one process.
 *
 * Why this exists: Render has no free background worker — the plan table for workers starts at
 * a paid instance — while free web services are available. The worker is not optional (it owns
 * every collector and all twelve pipeline queues), so on a free plan the only way to have one
 * at all is to run it beside the API in the single web service.
 *
 * This is a deployment shape, not an architectural change. Both entry points are unmodified
 * side-effectful modules; this file imports them in order and otherwise does nothing. Run them
 * as separate services (`bun services/api/src/main.ts` and `bun services/worker/src/main.ts`)
 * wherever the budget allows, which is what `infra/docker-compose.yml` and the two Dockerfiles
 * already do — the API and worker share a database and a Redis and never call each other, so
 * splitting them needs no code change in either direction.
 *
 * Two caveats worth knowing before relying on it:
 *
 * 1. A free web service sleeps when idle, and the worker sleeps with it. Collection resumes on
 *    the next request that wakes the service; the scheduler's interval buckets make the catch-up
 *    sweep idempotent, so nothing is collected twice, but nothing is collected while asleep
 *    either. An uptime check against `/api/v1/health` keeps it awake.
 * 2. One process means one set of resource limits. The API's latency and the worker's AI calls
 *    compete for the same 512 MB.
 *
 * The API is imported first so its environment check — which is the stricter of the two, and
 * includes the session secret — fails the boot before any queue is attached.
 */

console.info(
  JSON.stringify({
    level: "info",
    service: "combined",
    msg: "Starting API and worker in a single process",
  }),
);

await import("../services/api/src/main");
await import("../services/worker/src/main");
