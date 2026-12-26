# AI Football Reporter — V1 Architecture & Implementation Plan

> **V1 Principle:** Build a clean, production-grade **modular monolith** using the core TypeScript stack (`Nx`, `Bun`, `Elysia`, `Next.js`, `PostgreSQL + Drizzle`, `Redis + BullMQ`, `Better Auth`, `Google GenAI`, `Zod`, `Vitest`). Defer multi-service/distributed infrastructure that is not mandatory for V1.  
> **Coverage:** Premier League Big Six (Arsenal, Chelsea, Liverpool, Manchester City, Manchester United, Tottenham Hotspur) + selective major global football news.  
> **Out of Scope for V1:** X/Twitter or social-media publishing, comments, paywall/auth bypasses, microservices, gRPC, NATS, Docker Swarm.

---

## 1. V1 Stack & Simplifications

### 1.1 Retained Core Stack

| Layer                  | Choice                                                                          | Role in V1                                                                      |
| ---------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Monorepo & Tooling** | `Nx 22`, `pnpm`, `TypeScript 5.9` (strict), `oxlint` + `oxfmt`, `Vitest`        | Affected checks, fast lint/format, unit & integration tests                     |
| **Backend & Worker**   | `Bun` + `Elysia` + `Zod` + `@elysiajs/eden`                                     | Single API service (`api`) + background worker (`worker`)                       |
| **Web Frontend**       | `Next.js` (App Router, `Node 22`), `React 19`, `Tailwind CSS`, `TanStack Query` | Single Next.js app (`web`) with `(public)` and `(admin)` route groups           |
| **Database**           | `PostgreSQL 16/17` + `Drizzle ORM` (`postgres.js`)                              | Single relational database with full FKs, transactions, and SQL migrations      |
| **Queue & Cache**      | `Redis 7` + `BullMQ`                                                            | Scheduled collection, pipeline jobs, retries with backoff, dead-letter tracking |
| **Auth**               | `Better Auth`                                                                   | Session-based admin login/logout inside `api`                                   |
| **AI**                 | `Google GenAI` (Gemini) + pluggable `OpenAI` adapter                            | Structured JSON classification, evidence analysis, reporting, review            |
| **Deploy**             | Standard `Dockerfile`s (`api`, `worker`, `web`) + managed Postgres & Redis      | Simple 3-container deployment + CI workflow                                     |

### 1.2 Deliberately Deferred Past V1 (Avoided Complexity)

| Component                                      | Why Deferred for V1                                                                                                  | V2 Upgrade Path                                                         |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Separate `gateway` service + Redis Lua scripts | `Elysia` middleware in `services/api` handles CORS, CSRF, rate limits, and request IDs directly.                     | Extract `services/gateway` only if splitting into multiple public APIs. |
| `gRPC / Buf / proto/`                          | Domain modules communicate via direct TypeScript calls inside the monolith.                                          | Add `proto/` only when services split across hosts.                     |
| `NATS JetStream` + `event_outbox`              | `BullMQ` on Redis 7 already provides durable async queues, retries, and scheduling.                                  | Add NATS if cross-service event fan-out grows beyond Redis/BullMQ.      |
| Database-per-service + `PgBouncer`             | Single Postgres DB keeps `stories ↔ evidence ↔ reports ↔ publications` ACID with simple joins.                       | Split schemas/DBs if independent scaling requires it.                   |
| `MongoDB` & `S3/MinIO`                         | Postgres `jsonb` handles source metadata and AI payloads; club logos/assets use local static/URL references in V1.   | Add S3 when storing uploaded/cached media files.                        |
| Separate `apps/auth` & `apps/admin`            | Next.js `(public)` and `(admin)` route groups in `apps/web` avoid extra apps, builds, and cross-origin cookie setup. | Split `apps/admin` if team/traffic isolation requires it.               |
| `Docker Swarm` + `Prometheus/Loki/Grafana`     | Structured JSON logs + `/health` endpoints + Admin **Jobs & Operations** page satisfy SRS §4.14 for V1.              | Add Prometheus/Loki/Grafana dashboards once running in multi-node prod. |

---

## 2. V1 Monorepo Structure

Only create packages when they hold real code (no empty scaffolding).

```text
football-reporter/
├── apps/
│   └── web/                        # Next.js (Public website + /admin editorial console)
│       └── src/
│           ├── app/
│           │   ├── (public)/       # Home, teams, transfers, articles/[slug], search, about, sitemap.ts
│           │   └── (admin)/        # Login, overview, incoming, stories, reports, sources, teams, policies, jobs
│           ├── features/           # Public & admin feature modules
│           ├── components/         # Shared UI
│           └── lib/                # Eden client, TanStack Query setup
│
├── services/
│   ├── api/                        # Elysia on Bun — REST /api/v1 (public + admin) + Better Auth
│   │   └── src/
│   │       ├── app.ts              # Exports `export type ApiApp = typeof app` for Eden
│   │       ├── main.ts             # HTTP server + graceful shutdown
│   │       ├── middleware/         # Request ID, auth guard, rate-limit, error handler
│   │       ├── routes/             # public/* and admin/* route handlers (thin controllers)
│   │       ├── modules/            # Domain services: teams, sources, stories, reports, publishing, policies
│   │       └── schemas/            # Zod request/response DTOs
│   │
│   └── worker/                     # Bun + BullMQ — Scheduled source collection & AI/editorial pipeline
│       └── src/
│           ├── main.ts             # Boots BullMQ workers + recurring scheduler + graceful shutdown
│           ├── jobs/               # source.collect, news.normalize, news.classify, story.match, report.generate, report.publish...
│           └── workers/            # Bounded-concurrency job processors
│
├── packages/                       # Shared workspace libraries (@football-reporter/*)
│   ├── tsconfig/                   # Strict TS base config
│   ├── core/                       # State machines, domain rules, importance scoring, errors, UTC helpers
│   ├── database/                   # Drizzle client, schema, SQL migrations (`drizzle/`), seeds
│   ├── queue/                      # BullMQ queue factory, job types, retry/dead-letter helpers
│   ├── news-sources/               # SourceProvider interface, RSS/Atom adapter, REST adapter, normalizer
│   ├── ai/                         # AIProvider interface, Gemini & OpenAI adapters, prompt loader, Zod guards
│   ├── validation/                 # Backend editorial validation, evidence-ID grounding, anti-rumor rules
│   └── eden/                       # Type-only Eden Treaty client importing `ApiApp`
│
├── prompts/                        # Versioned prompt files
│   ├── classification/v1.md
│   ├── verification/v1.md
│   ├── reporting/v1.md
│   └── editorial-review/v1.md
│
├── infra/
│   ├── docker/
│   │   ├── Dockerfile.api
│   │   ├── Dockerfile.worker
│   │   └── Dockerfile.web
│   └── docker-compose.yml          # Local Postgres 17 + Redis 7
│
├── docs/                           # prd.md, srs.md, IMPLEMENTATION_PLAN.md
├── nx.json
├── package.json
└── pnpm-workspace.yaml
```

---

## 3. Architecture & Processing Pipeline

### 3.1 Runtime Overview

```mermaid
flowchart LR
    Reader["Public Reader / Admin"] --> Web["apps/web (Next.js)"]
    Web -- "Eden Treaty (/api/v1)" --> API["services/api (Elysia / Bun)"]
    API <--> PG[("PostgreSQL 16/17")]
    API -- "enqueue jobs" --> Redis[("Redis 7 (BullMQ)")]
    Redis <--> Worker["services/worker (Bun + BullMQ)"]
    Worker <--> PG
    Worker --> Sources["Approved RSS & REST Sources"]
    Worker --> AI["Google GenAI (Gemini) / OpenAI"]
```

### 3.2 Asynchronous BullMQ Pipeline

Each job carries a `jobId` / idempotency key, bounded concurrency, exponential backoff, and dead-letter state (`FAILED` after `maxAttempts`):

1. **Collection (`source.collect`):** Scheduler checks active sources due by `collection_interval_seconds`. Each source runs independently (one failure never blocks others), logs to `source_fetch_logs`, respects rate limits & `ETag`/`If-Modified-Since`, and never bypasses paywalls/auth/CAPTCHAs.
2. **Normalize & Deduplicate (`news.normalize` → `news.deduplicate`):** Extracts permitted excerpt + UTC timestamps, canonicalizes URL, checks `(source_id, external_id)`, `original_url`, and `content_hash` / `normalized_content_hash`.
3. **Classify & Extract (`news.classify`):** Deterministic `team_aliases` matching + AI classification (`Task A`: category, clubs/players/managers/competitions, transfer stage, uncertainty) + configurable hybrid **Importance Score** (Big Six involvement, source reliability, recency, event significance).
4. **Story Grouping & Evidence (`story.match` → `story.evaluate_evidence`):** Groups related items into one `stories` row; extracts factual claims (`evidence`); groups syndicated rewrites under `source_independence_group` (so repeated rewrites count as 1 independent source); sets verification level (`official`, `strong`, `moderate`, `weak`, `conflicting`).
5. **AI Generation & Validation (`report.generate` → `report.validate`):** Generates structured JSON (`Task C`), runs optional AI review (`Task D`), then runs strict backend validation in `packages/validation` (Zod schema, every cited `evidence_id` exists in DB for that story, transfer rumors cannot use confirmed wording).
6. **Publish (`report.publish`):** Checks `editorial_policies`, global kill switch, and `UNIQUE(report_id, platform)` constraint before publishing to `publications`. Weak/conflicting/uncertain reports are held in `NEEDS_REVIEW`.

---

## 4. Database ERD (Single PostgreSQL Database)

All timestamps use `timestamptz` in **UTC**.

```mermaid
erDiagram
    users ||--o{ admin_audit_logs : logs
    teams ||--o{ team_aliases : has
    teams ||--o{ players : has
    teams ||--o{ managers : has
    sources ||--o{ source_fetch_logs : records
    sources ||--o{ news_items : yields
    stories ||--o{ story_news_items : links
    news_items ||--o{ story_news_items : belongs_to
    stories ||--o{ evidence : supported_by
    news_items ||--o{ evidence : originates
    stories ||--o{ story_entities : tags
    stories ||--o{ reports : generates
    reports ||--o{ report_sources : cites
    evidence ||--o{ report_sources : backs
    reports ||--o{ report_revisions : tracks
    reports ||--o| publications : published_as

    users {
        uuid id PK
        text email UK
        text password_hash
        text display_name
        text role
        boolean is_active
    }
    teams {
        uuid id PK
        text name
        text slug UK
        text short_name
        text country
        text logo_url
        boolean is_monitored
    }
    team_aliases {
        uuid id PK
        uuid team_id FK
        text alias
        text normalized_alias UK
    }
    sources {
        uuid id PK
        text name
        text base_url
        text source_type
        text endpoint_url UK
        text reliability_level
        text license_type
        boolean is_active
        int collection_interval_seconds
        text credential_reference
        timestamptz last_success_at
        timestamptz last_failure_at
    }
    news_items {
        uuid id PK
        uuid source_id FK
        text external_id
        text original_url UK
        text original_title
        text description
        text permitted_excerpt
        text author
        timestamptz published_at
        timestamptz collected_at
        text content_hash
        text normalized_content_hash
        text processing_status
    }
    stories {
        uuid id PK
        text title
        text slug UK
        text summary
        text primary_category
        text story_type
        text transfer_stage
        numeric importance_score
        text verification_status
        text processing_status
        timestamptz first_seen_at
        timestamptz last_updated_at
    }
    evidence {
        uuid id PK
        uuid story_id FK
        uuid news_item_id FK
        text claim_text
        text evidence_level
        text source_independence_group
        numeric confidence
        text evaluation_reason
    }
    reports {
        uuid id PK
        uuid story_id FK
        text title
        text slug UK
        text summary
        text body
        text primary_category
        text report_type
        text confirmation_status
        text editorial_status
        text publication_status
        text generated_by
        text prompt_version
        text model_name
    }
    publications {
        uuid id PK
        uuid report_id FK
        text platform
        text status
        timestamptz published_at
        timestamptz unpublished_at
        text public_url
        text error_message
    }
```

Additional supporting tables from SRS §6.1: `players`, `managers`, `competitions`, `news_item_entities`, `source_fetch_logs`, `story_entities`, `report_sources`, `report_revisions`, `ai_runs`, `processing_jobs` (mirrors BullMQ job audit/retry state for the Admin UI), `editorial_policies` (including global auto-publish kill switch), `admin_audit_logs`.

### Core Constraints & Indexes

- `UNIQUE(source_id, external_id)` (partial where non-null), `UNIQUE(original_url)`, `UNIQUE(source_id, content_hash)` on `news_items`.
- `UNIQUE(normalized_alias)` on `team_aliases`; `UNIQUE(story_id, news_item_id)` on `story_news_items`.
- `UNIQUE(slug)` on `teams`, `stories`, `reports`.
- `UNIQUE(report_id, platform)` on `publications` (guarantees idempotent V1 `website` publishing).
- `INDEX(processing_status)`, `INDEX(published_at DESC)`, and PostgreSQL GIN `tsvector` index on published `reports` for fast search.

---

## 5. Domain State Machines & Guardrails

All transitions live in `packages/core` and are enforced in `services/api` / `services/worker` inside DB transactions:

- **News Item:** `COLLECTED → NORMALIZED → CLASSIFIED → LINKED_TO_STORY → PROCESSED` (or `FAILED ↔ RETRY_PENDING`)
- **Story:** `NEW → PROCESSING → AWAITING_EVIDENCE → VERIFIED → REPORT_REQUIRED → REPORT_GENERATED → COMPLETED` (Branches: `NEEDS_REVIEW`, `REJECTED`, `MERGED`, `ARCHIVED`)
- **Report:** `DRAFT → VALIDATING → NEEDS_REVIEW → APPROVED → READY_TO_PUBLISH → PUBLISHING → PUBLISHED` (Branches: `REJECTED`, `FAILED`, `RETRACTED`, `CORRECTED`)

**Non-negotiable Rules:**

- **AI Output is Untrusted (BR-005):** AI never writes to DB or publishes directly; backend validates JSON schema + verifies every `evidence_id` exists in PostgreSQL.
- **Transfer Rumor Safety (BR-002):** Transfer rumors/speculation cannot be auto-published as confirmed transfers and must retain source attribution.
- **Prompt Injection Defense (SRS §10.3):** External article text is isolated as untrusted data delimiters and cannot alter publishing rules or inject trusted URLs.

---

## 6. External Providers, Costs & Licensing

- **News Sources:** Start with permitted public RSS/Atom feeds (official club feeds where exposed, BBC Sport, Guardian Football, etc.) respecting `collection_interval_seconds`, `ETag`, and `permitted_excerpt` only (no scraping behind paywalls/CAPTCHAs). Optional licensed REST APIs (e.g., Football-Data.org, Guardian Open Platform, API-Football) require API keys via env vars and paid tiers for commercial production.
- **AI Providers:** Primary **Google GenAI (Gemini)** (Flash for classification/claim extraction; Pro for article synthesis/review) + pluggable **OpenAI** fallback adapter. Token usage and errors are logged in `ai_runs`. Only stories meeting the importance threshold trigger AI report generation to control cost.

---

## 7. V1 Implementation Plan (6 Testable Phases)

### Phase 1 — Workspace, Database, Auth & App Skeleton

- **Build:**
  - `Nx` + `pnpm` + `Bun` workspace, `oxlint` + `oxfmt`, `Vitest`, `infra/docker-compose.yml` (Postgres 17 + Redis 7).
  - `packages/core` (state machines, UTC helpers, errors), `packages/database` (Drizzle schemas + initial SQL migrations for core tables + `seed.ts` for Big Six clubs, aliases, categories, and default policies), `packages/queue` (BullMQ setup).
  - `services/api` (Elysia, `/health`, Better Auth admin login/logout, auth guard middleware, `admin_audit_logs`) + `packages/eden`.
  - `apps/web` shell (`Next.js` + Tailwind + TanStack Query) with basic public layout and `/admin/login`.
- **Verify:** Clean DB migration from scratch, seed script runs idempotently, unit tests for state transitions pass, integration tests verify `/api/v1/admin/*` rejects unauthenticated requests.

### Phase 2 — Source Management, RSS Collection & Deduplication

- **Build:**
  - `packages/news-sources`: `SourceProvider` interface, RSS/Atom adapter (`ETag`, timeout, excerpt truncation), REST adapter interface, normalizer, content hashing.
  - `services/api` admin routes for **Teams/Aliases**, **Sources** (CRUD + manual collect trigger), and **Incoming News**.
  - `services/worker` jobs: `source.collect` (per-source isolation + `source_fetch_logs` + retry), `news.normalize`, `news.deduplicate`.
  - Admin UI pages for **Sources**, **Teams**, and **Incoming News** in `apps/web/(admin)`.
- **Verify:** Unit tests for normalization & deduplication; integration test collecting real/mocked RSS feeds confirming failure isolation (Flow D) and zero duplicate `news_items`.

### Phase 3 — Classification, Story Grouping & Evidence Verification

- **Build:**
  - `packages/ai`: `AIProvider` interface, Google GenAI (Gemini) adapter + OpenAI adapter, `prompts/classification/v1.md` & `prompts/verification/v1.md`, `ai_runs` persistence.
  - Deterministic `team_aliases` matcher + hybrid configurable **Importance Score** (`FR-PRIORITY-001..004`).
  - `services/worker` jobs: `news.classify`, `story.match` (group related items into one story), `story.evaluate_evidence` (independence grouping per BR-003, verification levels).
  - `services/api` + Admin UI for **Stories & Evidence Inspector** (including **Merge** and **Split** story actions).
- **Verify:** Unit tests for alias matching, independence grouping, importance scoring, and transfer-stage mapping; integration test confirming multiple outlets consolidate into one story (Flow C).

### Phase 4 — AI Report Generation, Validation & Editorial Review

- **Build:**
  - `prompts/reporting/v1.md` & `prompts/editorial-review/v1.md` in `packages/ai`.
  - `packages/validation`: backend validation checks (Zod schema, DB verification of `evidence_id`s and `source_id`s, transfer-rumor wording guard, length bounds, duplicate report check).
  - `services/worker` jobs: `report.generate`, `report.validate`, `report.recheck`.
  - `services/api` + Admin UI **Reports Review Queue** (inspect evidence side-by-side, edit title/summary/body, approve, reject with required reason, manual publish).
- **Verify:** Integration tests with mocked Gemini responses verifying Flow B (rumors held in `NEEDS_REVIEW`), rejection of fabricated `evidence_id`s, and editorial state transitions.

### Phase 5 — Publishing Engine, Public Website & Corrections

- **Build:**
  - `services/worker` jobs: `report.publish` (enforces `BR-001` & `BR-008` idempotency via `UNIQUE(report_id, platform)`), `report.correct`.
  - `services/api` public endpoints (`/articles`, `/articles/:slug`, `/articles/:slug/related`, `/teams`, `/teams/:slug/articles`, `/categories`, `/transfers`, `/search`) strictly filtering to `PUBLISHED` records.
  - `apps/web/(public)` editorial pages: Home (lead story, breaking news, Big Six, transfers, analysis), Team pages, Transfers page, Category listings, Search & filters, Article page (sources, confirmation badge, correction notice, AI-assisted disclosure), About page, `sitemap.xml`, SEO metadata.
  - Admin **Editorial Policies**, **Global Kill Switch**, and **Correction/Retraction** workflows (`report_revisions`).
- **Verify:** E2E tests for **Flow A** (auto-publish to public site) and **Flow E** (correction & retraction), plus verification that unpublished/rejected reports return 404 on public endpoints.

### Phase 6 — V1 Production Readiness & CI/CD

- **Build:**
  - Admin **Overview** & **Jobs / Operations** pages (failed/pending jobs, manual job retry button, source health status).
  - `Dockerfile.api`, `Dockerfile.worker`, `Dockerfile.web` + `.env.example` + setup/deploy docs.
  - Single GitHub Actions CI workflow (`oxfmt`, `oxlint`, `typecheck`, `vitest`, `next build`, migration check).
  - Full E2E suite covering **Flows A–E** + security checks (rate limits, SSRF check on source URLs, HTML/Markdown sanitization).
- **Verify:** All unit, integration, and E2E tests (Flows A–E) pass in CI; container build and migration smoke test pass cleanly.

---

## 8. Post-V1 Plan (Phases 7–9)

V1 closed with the pipeline, console, public site, containers and CI complete. These three
phases took it from _structurally finished_ to _operating_. All three are implemented.

### Phase 7 — Go live

- **Built:**
  - `packages/database/src/source-catalog.ts`: 11 verified public RSS feeds, each confirmed live
    with the collector's own User-Agent, plus `OMITTED_SOURCES` recording what was rejected and
    why. `scripts/verify-sources.ts` re-checks them before a deploy.
  - `sources.publisher_key` so one publisher's many feeds count as one outlet (BR-003).
  - Graded publishing policies: `editorial_policies.minimum_importance_score` and
    `.max_publishes_per_hour`, enforced in `packages/validation`, with migration `0003`
    upgrading only rows still holding V1's defaults.
  - AI cost accounting: token and cost columns on `ai_runs`, a price table in
    `packages/ai/src/pricing.ts`, and an `AI_DAILY_COST_LIMIT_USD` gate before the only
    unbounded paid call.
  - Operational health: queue depths, source auto-deactivation after repeated failures, a
    `/health` that probes Postgres and Redis, and boot-time env validation in `packages/core`.
- **Verified:** `services/worker/__tests__/phase7.test.ts`, `packages/core/__tests__/env.test.ts`,
  `packages/ai/__tests__/pricing.test.ts`, plus deep-health and operations tests in the API suite.

### Phase 8 — Follow stories instead of duplicating them

- **Built:**
  - `match-story.ts` lets `REPORT_GENERATED` and `COMPLETED` stories absorb later coverage, so
    outlets reporting after the first article no longer open a parallel story.
  - A `report.update` queue and `update-report.ts`, which regenerates from current evidence and
    **validates the candidate before swapping it in** — a live article is never replaced by
    text that could not itself be published.
  - Cross-story duplicate detection over a 72-hour window in `packages/validation`.
  - Byline and publisher-key grouping in `deriveSourceIndependenceGroup` (BR-003).
  - `packages/ai/eval/`: hand-labelled fixtures and `pnpm eval:prompts`, which scores the
    deterministic classifier offline and fails CI below its accuracy floors.
- **Verified:** `services/worker/__tests__/phase8.test.ts`,
  `packages/ai/__tests__/classification-eval.test.ts`, and the eval gate in CI.

### Phase 9 — Deepen the reader product

- **Built:**
  - Imagery: feed image extraction across RSS, Media RSS and Atom (SSRF-checked),
    `sources.image_use_allowed` defaulting to **false**, lead-image selection in
    `packages/core/src/imagery.ts`, and our own badges and category artwork.
  - Caching: tagged ISR windows replacing `cache: "no-store"`, `Cache-Control` on public API
    responses with `no-store` everywhere else, and `POST /api/revalidate` called by the publish,
    update and correction jobs so a correction reaches readers at once.
  - SEO: `metadataBase`, `NewsArticle` JSON-LD with machine-readable citations, breadcrumbs,
    `WebSite` + `Organization`, per-article Open Graph images, and a Google News sitemap.
  - Atom feeds at `/feed.xml`, `/clubs/<slug>/feed.xml` and `/category/<slug>/feed.xml`.
  - Fixtures and results from Football-Data.org's free tier, degrading to hidden without a key.
- **Verified:** `packages/core/__tests__/imagery.test.ts`,
  `packages/news-sources/__tests__/feed-imagery.test.ts` and `football-data.test.ts`,
  `services/worker/__tests__/phase9.test.ts`, the cache-header and fixtures tests in the API
  suite, and `apps/web/__tests__/` for the Atom and JSON-LD output.

### Deferred to Phase 10

The in-memory rate limiter in `services/api/src/middleware/rate-limit.ts` breaks across
replicas and must move to Redis before a second API replica is ever run. The `setInterval`
scheduler in `services/worker/src/main.ts` assumes a single worker. There is no load or
browser-level E2E testing. None of it matters until the site has traffic.
