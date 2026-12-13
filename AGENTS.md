# AI Football Reporter — Agent Working Rules

Read [docs/prd.md](./docs/prd.md), [docs/srs.md](./docs/srs.md), and [docs/IMPLEMENTATION_PLAN.md](./docs/IMPLEMENTATION_PLAN.md) before modifying code.

## Project Scope (V1)

- **Product:** Automated AI football newsroom covering the Premier League Big Six (Arsenal, Chelsea, Liverpool, Manchester City, Manchester United, Tottenham Hotspur) plus selective major global football news.
- **Architectural Style:** Lean V1 **modular monolith** in an Nx + pnpm + Bun monorepo. Keep complexity proportional to V1; do **not** introduce microservices, gRPC, NATS, MongoDB, Docker Swarm, or X/social publishing in V1.

## Tech Stack

- **Monorepo & Tooling:** Nx 22, pnpm workspace, TypeScript (strict), `oxlint`, `oxfmt`, Vitest
- **Backend & Worker:** Bun + Elysia + Zod + `@elysiajs/eden` + BullMQ (Redis 7)
- **Web Frontend:** Next.js (App Router, React 19, Tailwind CSS, TanStack Query) — single app with `(public)` and `(admin)` route groups
- **Database:** PostgreSQL + Drizzle ORM (`postgres.js`) with SQL migrations
- **Auth:** Better Auth (session-based admin authentication)
- **AI:** Google GenAI (Gemini) primary + OpenAI fallback behind `@football-reporter/ai`

## Repository Map

- `apps/web/` — Next.js public newsroom & `/admin` console
- `services/api/` — Elysia HTTP API (`/api/v1`) + Better Auth
- `services/worker/` — Bun + BullMQ scheduled collectors & async pipeline workers
- `packages/` — Shared libraries (`@football-reporter/*`): `tsconfig`, `core`, `database`, `queue`, `news-sources`, `ai`, `validation`, `eden`
- `prompts/` — Versioned AI prompt templates
- `infra/` — Dockerfiles and local `docker-compose.yml`
- `docs/` — PRD, SRS, and implementation plan

## Non-Negotiable Rules

1. **Follow Phased Order:** Implement one phase at a time per `docs/IMPLEMENTATION_PLAN.md`. Do not skip migrations or generate the entire app in one pass.
2. **Thin Controllers, Pure Domain:** Never put business rules or state transitions inside Elysia route handlers; keep them in domain modules and `packages/core`.
3. **Untrusted Inputs & AI Output:** Treat external news feeds and LLM responses as untrusted. Validate all AI outputs with Zod, verify every cited `evidence_id` against PostgreSQL, and never allow AI output to publish directly.
4. **Editorial Integrity:** Never describe transfer rumors as confirmed facts. Never count syndicated rewrites of the same original report as independent confirmation. Never scrape behind paywalls, logins, or CAPTCHAs.
5. **Idempotency & Time:** Store all timestamps in UTC (`timestamptz`). Enforce uniqueness and idempotent publishing at the PostgreSQL constraint level (`UNIQUE(report_id, platform)`), not in app memory alone.
6. **Public/Admin Isolation:** Public API endpoints must never expose drafts, rejected reports, or internal evidence notes.
7. **No Empty Abstractions:** Do not create unused packages or speculative abstractions.
8. **Code Quality:** Use strict TypeScript, parameterized Drizzle queries, structured logging without secrets, and write Vitest unit/integration tests for every domain rule.
