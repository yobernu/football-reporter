---
name: monorepo-workflow
description: >-
  Defines daily Nx, Bun, pnpm, linting, formatting, and Vitest verification
  workflows for football-reporter. Use when setting up workspace projects,
  running checks, creating migrations, or verifying a completed phase.
---

# Monorepo Workflow & Quality Gates

## 1. Toolchain Commands

Run commands from the repository root:

- `pnpm install` — Install workspace dependencies
- `pnpm quality` — Run `oxlint` and `oxfmt` checks across the workspace
- `pnpm typecheck` — Run TypeScript strict typechecking via Nx
- `pnpm test` — Run Vitest unit/integration tests via Nx (`nx affected -t test`)
- `pnpm build` — Build affected apps/packages via Nx
- `pnpm nx show projects` — List registered workspace apps, services, and packages

## 2. Adding or Updating Workspace Projects

- Register every app (`apps/*`), service (`services/*`), and package (`packages/*`) in `pnpm-workspace.yaml` and give it a valid `package.json` (`@football-reporter/<name>`) and `tsconfig.json` extending `packages/tsconfig/base.json`.
- Only create files and packages needed for the current phase in [docs/IMPLEMENTATION_PLAN.md](../../../docs/IMPLEMENTATION_PLAN.md).

## 3. Phase Completion Checklist

Before marking any phase complete:

1. Run `pnpm quality` (`oxlint` + `oxfmt`) with zero errors.
2. Run `pnpm typecheck` across affected projects.
3. Run `pnpm test` (`vitest`) covering new domain rules, state transitions, and integration paths.
4. Verify Drizzle SQL migrations apply cleanly from scratch when database schemas changed.
