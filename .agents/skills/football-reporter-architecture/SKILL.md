---
name: football-reporter-architecture
description: >-
  Guides agents on the V1 modular-monolith architecture, monorepo layout,
  package boundaries, and simplicity guardrails for football-reporter.
  Use when designing modules, adding services/packages, wiring Elysia + Eden
  or Drizzle + BullMQ, or checking whether a feature belongs in V1.
---

# Football Reporter V1 Architecture Guide

Use this skill whenever adding modules, routes, packages, or infrastructure to `football-reporter`.

## 1. Core Architectural Boundaries

- **Monorepo Layout:**
  - `apps/web`: Single Next.js App Router app with `(public)` and `(admin)` route groups. Uses `@football-reporter/eden` for type-safe API calls.
  - `services/api`: Single Elysia server on Bun exposing `/api/v1/*` and Better Auth endpoints. Exports `type ApiApp` from `src/app.ts` (type-only import for `packages/eden`).
  - `services/worker`: Bun process running BullMQ workers and recurring source collection schedules.
  - `packages/*`: Shared libraries imported via `@football-reporter/*`.
- **Dependency Direction:**
  - `apps/web` -> `packages/eden`, `packages/core` (types/schemas only)
  - `services/api` & `services/worker` -> `packages/core`, `packages/database`, `packages/queue`, `packages/news-sources`, `packages/ai`, `packages/validation`
  - Never import `services/api` runtime code into `apps/web` — `packages/eden` imports `type { ApiApp }` only.

## 2. V1 Simplicity Guardrails ("Don't Fancy It")

Do **not** introduce the following in V1 unless explicitly requested:

- No separate API gateway service, gRPC/Buf/`proto/`, or NATS JetStream/outbox tables.
- No multi-database splits, MongoDB, or S3/MinIO object storage.
- No separate `apps/admin` or `apps/auth` Next.js apps.
- No Docker Swarm, Kubernetes, or Prometheus/Loki/Grafana stacks.

## 3. Service & Package Conventions

- **Database (`packages/database`):** Single PostgreSQL database via Drizzle ORM (`postgres.js`). All timestamps in UTC. Always generate and verify SQL migrations (`drizzle/`) for schema changes.
- **API Routes (`services/api/src/routes/`):** Validate input/output with Zod. Call `services/api/src/modules/*` for business logic. Never expose unpublished reports on public routes.
- **Background Jobs (`services/worker` + `packages/queue`):** Use BullMQ on Redis 7 with explicit `jobId` idempotency keys, exponential backoff, bounded concurrency, and failure isolation per source.
- **Check Before Coding:** Confirm which phase in [docs/IMPLEMENTATION_PLAN.md](../../../docs/IMPLEMENTATION_PLAN.md) is active and avoid implementing future-phase scope early.
