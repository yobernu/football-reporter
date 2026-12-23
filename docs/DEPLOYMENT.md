# Setup & Deployment

How to run AI Football Reporter locally and how to deploy it. Written for an engineer who has
the repository and a Docker host, and who has not worked on this codebase before.

## What you are running

Four processes and two backing services:

| Process           | What it does                                               | Port  |
| ----------------- | ---------------------------------------------------------- | ----- |
| `services/api`    | Elysia HTTP API (`/api/v1`) and Better Auth admin sessions | 3000  |
| `services/worker` | Scheduled collectors and the BullMQ processing pipeline    | —     |
| `apps/web`        | Next.js public newsroom and `/admin` console               | 31302 |
| migrations        | One-shot Drizzle SQL migration run before the others start | —     |
| PostgreSQL 17     | All application state                                      | 5432  |
| Redis 7           | BullMQ queues                                              | 6379  |

The API and worker share one database and one Redis instance. They do not call each other.

## Local development

```bash
cp .env.example .env            # then edit the secrets, see below
pnpm install
pnpm docker:up                  # PostgreSQL + Redis only
pnpm db:migrate
pnpm db:seed                    # Big Six clubs, aliases, default editorial policies
pnpm db:seed-admin              # the first administrator, from ADMIN_* in .env
pnpm dev                        # api, worker and web together
```

The public site is then at <http://localhost:31302> and the console at
<http://localhost:31302/admin>.

`pnpm db:seed-admin` refuses to run unless `ADMIN_EMAIL` is set and `ADMIN_PASSWORD` is at
least 8 characters. There is deliberately no default password: a committed one is public
knowledge. Nothing else creates an administrator, so until this succeeds you cannot sign in.

If 5432 or 6379 is already taken on your machine, set `POSTGRES_PORT` / `REDIS_PORT` and point
`DATABASE_URL` / `REDIS_URL` at the new ports — no need to edit the compose file:

```bash
POSTGRES_PORT=5433 REDIS_PORT=6380 pnpm docker:up
```

The `docker:*` scripts run compose from the repository root with `--env-file .env`. Compose
otherwise looks for an `.env` beside `infra/docker-compose.yml`, and the required variables
fail to interpolate — even for a Postgres-only start.

### Running without AI keys

Leave `GEMINI_API_KEY` and `OPENAI_API_KEY` empty. Every AI step then falls back to its
deterministic path: classification uses the team-alias table, evidence is scored from source
reliability, and report generation is skipped. The pipeline still runs end to end. Tests never
call a provider — they inject stubs.

## Secrets

Set these from your environment or a secret manager; never commit them.

| Variable                            | Required  | Notes                                                     |
| ----------------------------------- | --------- | --------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                | yes       | 32+ random characters. Rotating it signs every admin out. |
| `DATABASE_URL`                      | yes       | Include `?sslmode=require` against a managed database.    |
| `REDIS_URL`                         | yes       |                                                           |
| `ADMIN_PASSWORD`                    | first run | Only read by `pnpm db:seed-admin`. Minimum 8 characters.  |
| `ADMIN_EMAIL`                       | first run | Also only read by `pnpm db:seed-admin`.                   |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | no        | Omit to run the deterministic fallback.                   |

Logs are structured JSON and deliberately carry no secrets, tokens or passwords
(NFR-SEC-008). Keep it that way when adding log lines.

## Running the whole stack in Docker

```bash
export BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
pnpm docker:app
```

The `app` profile adds `migrate`, `api`, `worker` and `web` to the two backing services.
`migrate` runs the SQL migrations and exits; the API and worker wait for it to finish
successfully, so a failed migration stops the deploy rather than starting services against an
old schema.

Seed once, after the first start:

```bash
docker compose -f infra/docker-compose.yml --profile app exec api bun packages/database/src/seed.ts
docker compose -f infra/docker-compose.yml --profile app exec api bun services/api/src/seed-admin.ts
```

### Building the images individually

Each Dockerfile expects the **repository root** as its build context:

```bash
docker build -f infra/docker/Dockerfile.api    -t football-reporter-api .
docker build -f infra/docker/Dockerfile.worker -t football-reporter-worker .
docker build -f infra/docker/Dockerfile.web    -t football-reporter-web \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.com \
  --build-arg NEXT_PUBLIC_SITE_URL=https://news.example.com .
```

`NEXT_PUBLIC_*` values are compiled into the browser bundle. The admin console calls the API
from the browser, so pointing the web image at a different API means **rebuilding the image**,
not just changing an environment variable at run time.

The web image uses Next's `output: "standalone"`: the runtime stage carries the traced server
bundle and `.next/static` only, with no pnpm and no workspace `node_modules`, and starts with
`node apps/web/server.js`. `PORT` and `HOSTNAME` configure it at run time.

The API and worker images install the whole pnpm workspace and run the TypeScript directly
under Bun, which makes them large (~950 MB). `--filter` does not help: a `--frozen-lockfile`
install hydrates the full lockfile's virtual store whatever is filtered. Slimming them needs a
different packaging step, which V1 has not done.

## Deploying

1. Build and push the three images from a tagged commit.
2. Run the migration container (`bun packages/database/src/migrate.ts`) and let it exit 0
   before anything else starts. Migrations are forward-only; there is no down migration.
3. Start `api` and `web`. Both are stateless and can be scaled horizontally.
4. Start the `worker`. It is **not optional**: it owns every scheduled collector and all
   eleven pipeline queues, so without it no feed is collected, no story is grouped, no report
   is generated or validated, and nothing publishes. The API only reads and records editorial
   decisions. Its scheduler enqueues each due source under a job id derived from the
   source and the current interval bucket, so several workers sweeping at once collapse to one
   collection per source per interval rather than duplicating work. V1 is sized for a single
   worker; if you run more, watch Redis and database connection counts.
5. Terminate TLS in front of the API and web (NFR-SEC-001), and set `CORS_ORIGINS` to the
   website's real origin — it is an allowlist, not a wildcard.
6. Set `NODE_ENV=production`. This removes the localhost exception in the source-URL check, so
   a source can no longer be pointed at an internal address.

### Health and readiness

- API: `GET /api/v1/health` returns `{"status":"ok"}`. The API image has a `HEALTHCHECK` on it.
- Worker: no HTTP surface. It logs one structured line on boot once every queue is attached;
  treat the process exiting as the failure signal.
- Database and Redis: the compose file defines health checks for both.

## Operating the newsroom

- **Jobs & Operations** (`/admin/operations`) lists background jobs and per-source collection
  health, and re-queues a failed collection. One failing feed is isolated: it is marked
  `failing` there while every other source keeps collecting.
- **Editorial Policies** (`/admin/policies`) holds the per-category evidence thresholds and the
  **global kill switch**. Engage the switch to stop all automatic publishing at once; editors
  can still publish an approved report by hand. Both actions are audited with a reason.
- **Reports Review** (`/admin/reports`) is where drafts are approved, rejected, corrected and
  retracted. Integrity findings — a fabricated citation, a rumour worded as fact — cannot be
  overridden from the console.

## Backups

PostgreSQL holds everything that matters; Redis holds only in-flight queue state and can be
lost without data loss. Back up PostgreSQL with `pg_dump` on your normal schedule and verify a
restore into an empty database by running the migrations and then the dump.

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests to `main` and `dev`: format check,
lint, typecheck, migrations against a live PostgreSQL service, a migration drift check, the
full test suite, the Next.js build, and a build of all three container images. No AI provider
key is set in CI, so nothing reaches a model.
