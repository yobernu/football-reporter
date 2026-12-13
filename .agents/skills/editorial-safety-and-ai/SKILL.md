---
name: editorial-safety-and-ai
description: >-
  Enforces domain state machines, evidence verification, transfer-rumor rules,
  source licensing constraints, and AI prompt-injection/output validation rules.
  Use when implementing ingestion, classification, story matching, evidence
  scoring, AI generation, editorial validation, or publishing logic.
---

# Editorial Safety, Evidence & AI Guardrails

Follow these domain rules strictly across `packages/core`, `packages/news-sources`, `packages/ai`, `packages/validation`, `services/api`, and `services/worker`.

## 1. State Machines (Enforced in Domain Logic Only)

Never mutate status fields via generic `PATCH` endpoints. All transitions must go through explicit domain transition functions in `packages/core`:

- **NewsItem:** `COLLECTED -> NORMALIZED -> CLASSIFIED -> LINKED_TO_STORY -> PROCESSED` (or `FAILED <-> RETRY_PENDING`)
- **Story:** `NEW -> PROCESSING -> AWAITING_EVIDENCE -> VERIFIED -> REPORT_REQUIRED -> REPORT_GENERATED -> COMPLETED` (`NEEDS_REVIEW`, `REJECTED`, `MERGED`, `ARCHIVED`)
- **Report:** `DRAFT -> VALIDATING -> NEEDS_REVIEW -> APPROVED -> READY_TO_PUBLISH -> PUBLISHING -> PUBLISHED` (`REJECTED`, `FAILED`, `RETRACTED`, `CORRECTED`)

## 2. Source Ingestion & Copyright Compliance

- Collect **only** from configured, permitted RSS/Atom feeds and licensed REST APIs.
- **Never** bypass paywalls, logins, rate limits, or CAPTCHAs, and **never** mirror full third-party article bodies. Store metadata + `permitted_excerpt` and preserve `original_url`.
- Isolate source failures: one failing feed logs to `source_fetch_logs` and schedules retry without blocking other sources.

## 3. Evidence Independence & Transfer Rules

- Group syndicated/rewritten reports sharing the same originating report under one `source_independence_group` so repeated outlets do not inflate confirmation (`BR-003`).
- Evidence levels: `official`, `strong`, `moderate`, `weak`, `conflicting`.
- `weak` or `conflicting` evidence **must never** auto-publish; route to `NEEDS_REVIEW`.
- Transfer stages (`rumor`, `club_interest`, `negotiations`, `agreement`, `medical`, `official`, `completed`) must preserve uncertainty and outlet attribution (`BR-002`).

## 4. Untrusted AI & Prompt Security

- Wrap all external news text in explicit data delimiters inside `prompts/` templates; never let article text modify system instructions or publishing policies.
- Every AI call uses the `AIProvider` interface in `packages/ai` (Google GenAI primary, OpenAI fallback) and must log to `ai_runs` with `prompt_version` and `model_name`.
- Backend validation (`packages/validation`) must check:
  1. Strict Zod JSON schema conformance.
  2. Every cited `evidence_id` and `source_id` exists in PostgreSQL for that `story_id`.
  3. No confirmed phrasing when transfer stage or evidence level does not support it.
- Publishing requires `UNIQUE(report_id, platform)` in PostgreSQL and checks the global auto-publish kill switch (`BR-001`, `BR-008`).
