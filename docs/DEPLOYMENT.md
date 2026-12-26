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

Leave `GEMINI_API_KEYS`, `GEMINI_API_KEY` and `OPENAI_API_KEY` empty. Every AI step then falls
back to its deterministic path: classification uses the team-alias table, evidence is scored
from source reliability, and report generation is skipped. The pipeline still runs end to end.
Tests never call a provider — they inject stubs.

## Running on free Gemini keys

`GEMINI_API_KEYS` takes several keys, comma separated:

```bash
GEMINI_API_KEYS="key-one,key-two,key-three"
```

The worker rotates between them round-robin and tracks each key's quota separately. A key that
answers 429 is taken out of rotation and the call continues on the next one, so a rate limit
costs a retry rather than a job:

| What the provider said          | What happens to that key                                         |
| ------------------------------- | ---------------------------------------------------------------- |
| 429, per-minute quota           | Out for the delay it names, or 60s. Back automatically.          |
| 429, per-day quota              | Out until midnight US/Pacific, when Google's RPD resets.         |
| 400/403, key invalid or revoked | Disabled for good. Fix the key and redeploy.                     |
| Timeout, 5xx                    | Stays in rotation — that is the provider's fault, not the key's. |

**Free-tier quota is per Google Cloud project, not per key.** Three keys cut from one project
share one allowance and buy nothing. Create each in a separate project, or under a separate
Google account, or the pool is decoration.

### What happens when the keys run dry

The worker pauses **report generation** and **report updates**, and resumes them automatically
when the first key's quota resets. Nothing else stops:

- Collection, normalisation, deduplication and story matching never needed a model.
- Classification and evidence scoring fall back to their deterministic paths.
- Validation and publishing keep running, so work already written still reaches readers.

Stories wait in their queue and are written when quota returns — none is discarded. This is the
only part of the pipeline with no fallback, which is why it is the only part that waits.

Quota state lives in the `ai_key_states` table, not in the worker's memory, so a restart does
not forget that a key is spent and send the next call straight back into a 429. The table holds
a SHA-256 hash of each key and its last four characters — never the key itself. Keys the
operator has removed are deleted from it at boot.

### Watching it

`/admin` shows **Keys with quota**, the day's spend, and a per-key row with each key's status
and when it recovers. The worker logs one line per transition:

```json
{"level":"warn","service":"worker","job":"ai.keys","key":"gemini-2 (…aB3f)",
 "from":"available","to":"exhausted","cooldownUntil":"2026-12-27T08:00:00.000Z",
 "msg":"AI key gemini-2 is now exhausted"}
```

On the free tier it is this, not `AI_DAILY_COST_LIMIT_USD`, that decides whether the newsroom
can write: free keys cost nothing, so the spend ceiling never trips and the request quota is
the real limit. Set the cost ceiling anyway before moving to a paid key.

### Choosing a model

`GEMINI_MODEL` defaults to `gemini-flash-lite-latest`, a moving alias. Google retires numbered
models on its own schedule and a retired one fails every call with a 404 — which has broken
this newsroom twice. The alias follows the current flash-lite release, which is also the tier
with the largest free allowance. Pin a numbered version only if you need output that cannot
change under you, and then check it before each deploy:

```bash
curl -s https://generativelanguage.googleapis.com/v1beta/models \
  -H "x-goog-api-key: $GEMINI_API_KEY"
```

`ai_runs` records the model the alias actually resolved to, not the alias, so the audit trail
and the price lookup both name what really ran. A model with no entry in
`packages/ai/src/pricing.ts` is recorded unpriced and shows as **unpriced runs** on `/admin` —
add it there, or set `AI_MODEL_PRICES`, once you are paying for calls.

## Secrets

Set these from your environment or a secret manager; never commit them.

| Variable                            | Required  | Notes                                                     |
| ----------------------------------- | --------- | --------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                | yes       | 32+ random characters. Rotating it signs every admin out. |
| `DATABASE_URL`                      | yes       | Include `?sslmode=require` against a managed database.    |
| `REDIS_URL`                         | yes       |                                                           |
| `ADMIN_PASSWORD`                    | first run | Only read by `pnpm db:seed-admin`. Minimum 8 characters.  |
| `ADMIN_EMAIL`                       | first run | Also only read by `pnpm db:seed-admin`.                   |
| `GEMINI_API_KEYS`                   | no        | Comma-separated pool, rotated and quota-tracked.          |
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

## Deploying to Vercel and Render

The shape this repository is configured for: the website on Vercel, everything else on Render.

| Piece                     | Where  | Config                                     |
| ------------------------- | ------ | ------------------------------------------ |
| `apps/web` (site + admin) | Vercel | `apps/web/vercel.json`                     |
| `services/api`            | Render | `render.yaml` → `football-reporter-api`    |
| `services/worker`         | Render | `render.yaml` → `football-reporter-worker` |
| PostgreSQL, Key Value     | Render | `render.yaml`                              |

### Render

`render.yaml` is a Blueprint: point Render at the repository and it creates all four. Read the
comments at the top of the file first — they decide which of two shapes you get.

**The worker is not optional.** It owns every collector and all twelve queues; without it no
feed is collected and nothing publishes. Render has no free background worker (the worker plan
table starts at a paid instance), so either:

- **Two services** (the file as written). The worker runs on its own paid instance and is never
  asleep. This is the production shape.
- **One free service.** Delete the worker block and uncomment `dockerCommand` on the API, which
  runs both in one process via `scripts/start-combined.ts`. A free web service sleeps when
  idle and the worker sleeps with it, so collection stops until a request wakes it — point an
  uptime check at `/api/v1/health`. Both also share one 512 MB instance.

Notes on the Blueprint:

- Migrations run as `preDeployCommand`, so a release that would start against an old schema
  fails the deploy instead of failing at the first query.
- Key Value is set to `maxmemoryPolicy: noeviction`. BullMQ keeps job state in Redis; under any
  `allkeys-*` policy a memory ceiling silently drops queued jobs, and the pipeline looks idle
  rather than broken.
- Secrets are `sync: false` — Render prompts for them on first sync. `BETTER_AUTH_SECRET` and
  `REVALIDATE_SECRET` are generated; the worker reads `REVALIDATE_SECRET` from the API service
  so the two always match.
- `BETTER_AUTH_URL`, `CORS_ORIGINS` and `WEB_URL` can only be set after the first deploy, once
  Render and Vercel have assigned hostnames. Set them, then redeploy.
- **Free PostgreSQL is deleted after 30 days and has no backups.** Everything the newsroom owns
  is in PostgreSQL. Move it to a paid plan before it holds anything you want to keep; Key Value
  holds only in-flight queue state and can be lost without data loss.

Seed once, after the first successful deploy, from the API service's shell:

```bash
bun packages/database/src/seed.ts      # Big Six clubs, aliases, editorial policies
bun services/api/src/seed-admin.ts     # the first administrator, from ADMIN_*
```

### Vercel

Create a project from the same repository with **Root Directory** set to `apps/web` and
**Include source files outside of the Root Directory** enabled — the app imports workspace
packages from above it. `apps/web/vercel.json` then installs and builds from the monorepo root.

Set these in the Vercel project:

| Variable               | Value                                                                   |
| ---------------------- | ----------------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`  | The Render API's URL, e.g. `https://football-reporter-api.onrender.com` |
| `NEXT_PUBLIC_SITE_URL` | The site's own public URL — canonical links, sitemap, feeds             |
| `REVALIDATE_SECRET`    | The same value as the Render services                                   |

`NEXT_PUBLIC_*` values are compiled into the browser bundle, so changing either needs a
**redeploy**, not just a settings change. `output: "standalone"` is switched off automatically
on Vercel (it is for the Docker image) — nothing to configure.

Then close the loop on Render: set `CORS_ORIGINS` and `WEB_URL` to the Vercel URL and
`BETTER_AUTH_URL` to the API's own URL, and redeploy. `CORS_ORIGINS` is an allowlist, never a
wildcard, and the admin console calls the API from the browser, so a wrong value here shows up
as a console that cannot sign in.

### Health and readiness

- API: `GET /api/v1/health` probes PostgreSQL and Redis and returns
  `{"status":"ok","dependencies":{"database":true,"redis":true}}`, or **503** with
  `"status":"degraded"` and the failing dependency named. Point your load balancer at it. The
  body never contains a host, port or credential, so it is safe to expose. The API image has a
  `HEALTHCHECK` on it.
- Worker: no HTTP surface. It logs one structured line on boot once every queue is attached;
  treat the process exiting as the failure signal.
- Both services validate their configuration before connecting to anything and **refuse to
  start** on a missing `DATABASE_URL`/`REDIS_URL` or a `BETTER_AUTH_SECRET` under 32 characters.
  Every problem is listed in one fatal log line, so a bad deploy fails loudly and immediately
  rather than at the first request — or, in the secret's case, not at all.
- Database and Redis: the compose file defines health checks for both.

## Before you go live

Work through this once per environment.

1. **Check the feeds.** `bun scripts/verify-sources.ts` fetches every catalogued feed with the
   collector's own headers and reports item counts. Publishers retire feeds without notice, and
   several serve a bot-filter page rather than XML to automated clients — the script tells you
   which. Do not make a feed work by disguising the collector as a browser: a publisher that
   declines automated access has given its answer. Drop the feed, or use its licensed API.
2. **Check the model exists.** Google retires models on its own schedule, and a retired one
   fails every call with a 404. Classification and evidence scoring fall back to deterministic
   rules, but report generation has no fallback and simply stops:

   ```bash
   curl -s "https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY"
   ```

3. **Set a spend ceiling.** `AI_DAILY_COST_LIMIT_USD` is the only thing standing between a
   story-grouping bug and a large invoice. Stories over the limit are deferred, not discarded.
4. **Set `SOURCE_COLLECTOR_CONTACT_URL`** so a publisher who wants to talk to you can.
5. **Set `REVALIDATE_SECRET`** to the same value on the web app and the worker. Without it on
   the web app, `POST /api/revalidate` refuses everything; without it on the worker, purges are
   skipped. See _Caching and corrections_ below for why that matters.
6. **Review the editorial policies** at `/admin/policies` before enabling anything. See below.

### What publishes itself, and what does not

The seeded defaults are graded by how much damage a wrong call does:

| Category                                       | Minimum evidence | Publishes itself | Hourly ceiling |
| ---------------------------------------------- | ---------------- | ---------------- | -------------- |
| Breaking news, injuries                        | `strong`         | yes              | 6              |
| Club news                                      | `strong`         | yes              | 8              |
| Player news                                    | `strong`         | yes              | 6              |
| Match reports and previews                     | `strong`         | yes              | 10             |
| **Transfers**                                  | `official`       | yes              | 4              |
| Analysis, international, business & governance | `strong`         | **no**           | —              |

`strong` means at least two **independent** outlets. Independence counts newsrooms, not feeds:
BBC's main football feed and its six per-club feeds share a publisher key and together count
once, and a report credited to another outlet ("according to Sky Sports") is grouped under the
outlet it credits, so syndication cannot manufacture corroboration (BR-003).

Transfers require `official` — a club or league announcement. In practice **no transfer will
publish itself today**, because no Big Six club, nor the Premier League, nor UEFA still runs a
public feed, so transfer reports route to the review queue. That is the intended failure
direction (BR-002): the policy is written against evidence level rather than against whatever
happens to be seeded, so it starts working the moment an official source is added.

The hourly ceilings are a circuit breaker on automation only. Manual publications are recorded
with `trigger = 'manual'` and never count against them, so an editor working a big story by
hand is neither throttled nor able to exhaust the automation budget.

Upgrading an existing install: migration `0003` raises the old "review everything" defaults to
the table above, but **only for rows nobody has edited**. If you have already tuned a category,
your settings are kept and you should set its importance floor and ceiling yourself.

### Imagery and rights

**The default is our own art, and it is a deliberate call worth revisiting with whoever owns
your legal risk.**

A feed being publicly readable does not license the photography inside it. Most football
pictures in a publisher's feed belong to a wire agency, licensed to that publisher, not to
anyone who can read the XML. So `sources.image_use_allowed` defaults to **false** on every
source, and the collector stores a feed's image without ever showing it.

What readers see instead:

1. A publisher's photograph, **only** when an operator has set _Allow images_ on that source at
   `/admin/sources` — and then always with a visible credit linking back to the original
   article. The credit is a condition of the use, not decoration, so the page renders it
   whenever the credit field is set.
2. Otherwise, the primary club's badge. These are plain monograms in `apps/web/public/badges/`,
   drawn for this project. They are **not** the clubs' crests: a crest is a registered trademark
   and reporting on a club does not license reproducing one. If you obtain a licence, set that
   club's `teams.logo_url` and it takes precedence with no code change.
3. Otherwise, category artwork from `apps/web/public/artwork/`.

An article therefore always has an image, and none of the fallbacks carry a rights risk.

### Caching and corrections

Public pages are served from cache with short windows — 60s for the front page, 120s for
indexes, 300s for an article — and the public API sends matching `Cache-Control` headers so a
CDN in front of it does not undo them. Admin responses are `no-store`.

The windows are a backstop, not the mechanism. After a publish, update or correction commits,
the worker calls `POST /api/revalidate` on the web app with that article's cache tags, so the
change is visible on the next request. This matters most for corrections: leaving a
known-wrong sentence up because a page has not expired is the one staleness this site cannot
accept.

The call is best-effort and never fails a publish that has already committed — a failed purge
is logged, and the page's own window covers it within minutes.

### Fixtures and results (optional)

With `FOOTBALL_DATA_API_KEY` set, the worker syncs Premier League fixtures hourly from
Football-Data.org's free tier: a few days back so finished matches pick up their scores, and
30 days forward for the club pages' next-fixture strip. Clubs are matched to ours through the
alias table, and an opponent we do not monitor is stored by name and left unlinked rather than
guessed at.

Without the key, the table stays empty, `/fixtures` says fixture data is unavailable, and the
club pages hide their fixture strip. The feature never blocks a deploy.

### Feeds and discovery

`/feed.xml`, `/clubs/<slug>/feed.xml` and `/category/<slug>/feed.xml` serve Atom, summaries
only with a link back — the attribution, the confirmation label and any correction notice are
part of the story, and a feed carrying the body would republish the claim without them.
`/sitemap.xml` carries the archive; `/news-sitemap.xml` carries the last 48 hours in Google's
news schema. `robots.txt` lists both.

### Failing feeds

A source that fails `SOURCE_FAILURE_DEACTIVATE_THRESHOLD` collections in a row with no success
between is deactivated and stops being scheduled; one success resets the streak. The fetch logs
explaining why stay in `/admin/operations`, and re-enabling is one click once the feed is fixed.
Without this, a retired feed produces a failing job every interval forever and buries real
incidents in noise.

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
- **AI spend** appears on `/admin/operations`: today's estimated cost, the share of the daily
  ceiling used, and a per-task breakdown at `GET /api/v1/admin/ai-usage`. Prices come from an
  operator-maintained table in `packages/ai/src/pricing.ts` and are an estimate, not a bill —
  the provider's invoice is authoritative. A non-zero **unpriced runs** count means calls were
  made on a model with no price entry, so the day's total is an undercount; add the model to the
  table or set `AI_MODEL_PRICES`.
- **Queue backlog** is on the same page. `processing_jobs` only mirrors source collection, so
  the job table alone cannot show that report generation has stalled with stories waiting; the
  per-queue depths can.

## Backups

PostgreSQL holds everything that matters; Redis holds only in-flight queue state and can be
lost without data loss. Back up PostgreSQL with `pg_dump` on your normal schedule and verify a
restore into an empty database by running the migrations and then the dump.

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests to `main` and `dev`: format check,
lint, typecheck, migrations against a live PostgreSQL service, a migration drift check, the
full test suite, the Next.js build, and a build of all three container images. No AI provider
key is set in CI, so nothing reaches a model.
