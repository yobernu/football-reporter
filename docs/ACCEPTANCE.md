# V1 Acceptance Verification

Each acceptance criterion in SRS §14.4, and the automated test that proves it. Written for
anyone signing off the V1 release who wants to check the claim rather than take it on trust.

Run everything with a PostgreSQL and Redis instance reachable through `DATABASE_URL` and
`REDIS_URL`:

```bash
pnpm db:migrate && pnpm db:seed
pnpm exec nx run-many -t test --parallel=1
```

No test contacts an AI provider. Every AI path is exercised through an injected stub, and the
deterministic fallback is tested separately.

| #   | Criterion                                               | Proven by                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Admin can configure the six initial clubs               | `services/api/__tests__/acceptance.test.ts` — _ships the six initial clubs, monitored, with aliases_; _lets an administrator configure a club's details, monitoring and aliases_                                                                                                                                                    |
| 2   | Admin can add and deactivate sources                    | `services/api/__tests__/acceptance.test.ts` — _adds a source and then deactivates it so it stops being collected_; `services/worker/__tests__/e2e-flows.test.ts` — _stops collecting a source once it is deactivated, and resumes when it is not_                                                                                   |
| 3   | RSS sources can be collected                            | `packages/news-sources/__tests__/news-sources.test.ts` — _parses RSS 2.0 feeds and extracts UTC dates_; `services/worker/__tests__/worker.test.ts` — _collects RSS items without duplicates and flags cross-source duplicates_                                                                                                      |
| 4   | Collection failures are recorded                        | `services/worker/__tests__/worker.test.ts` — _isolates failing sources and records failure logs (Flow D)_; `services/worker/__tests__/e2e-flows.test.ts` — _Flow D: records a source failure, keeps other sources running, and recovers_                                                                                            |
| 5   | Duplicate news items are detected                       | `services/worker/__tests__/worker.test.ts` — _collects RSS items without duplicates and flags cross-source duplicates_                                                                                                                                                                                                              |
| 6   | Related news items can be grouped into stories          | `services/worker/__tests__/phase3.test.ts` — _consolidates multiple outlets covering one event into a single story (Flow C)_; `services/worker/__tests__/e2e-flows.test.ts` — _Flow C_; `packages/core/__tests__/classification.test.ts` — _groups a second outlet's version of the same event into the existing story_             |
| 7   | Story evidence is traceable to original sources         | `services/api/__tests__/stories.test.ts` — _returns the evidence inspector payload for one story_; `services/worker/__tests__/e2e-flows.test.ts` — _never writes evidence that is not grounded in a stored news item (BR-005)_                                                                                                      |
| 8   | Transfer stages are distinguished                       | `packages/core/__tests__/classification.test.ts` — _infers the strongest stage present in the text_; _caps confirmation at the evidence level even for official stages_                                                                                                                                                             |
| 9   | AI output follows a validated schema                    | `packages/ai/__tests__/ai.test.ts` — _rejects an unknown category instead of accepting it partially_; _rejects confidence values outside the 0..1 range_; _rejects evidence claims whose news item id is not a uuid_                                                                                                                |
| 10  | Unsupported AI output cannot be automatically published | `packages/validation/__tests__/rules.test.ts` — _rejects a fabricated evidence reference and blocks manual approval_; `services/worker/__tests__/phase4.test.ts` — _discards fabricated evidence references and blocks the report (FR-AI-006)_                                                                                      |
| 11  | Weak and conflicting evidence is held                   | `packages/core/__tests__/classification.test.ts` — _blocks auto-publication when sources conflict (FR-EVIDENCE-009)_; `services/worker/__tests__/phase4.test.ts` — _holds an unverified transfer rumour in NEEDS_REVIEW (Flow B)_; `services/worker/__tests__/e2e-flows.test.ts` — _Flow B_                                         |
| 12  | Eligible reports can be automatically published         | `services/worker/__tests__/phase5.test.ts` — _publishes an approved report to the website (Flow A)_; `services/worker/__tests__/e2e-flows.test.ts` — _Flow A: collects, classifies, groups, verifies, reports and publishes an article_                                                                                             |
| 13  | Public readers can browse articles and team pages       | `services/api/__tests__/public.test.ts` — _lists published articles with pagination and filters_; _filters club pages by team slug and returns empty for an unknown club_                                                                                                                                                           |
| 14  | Public readers can browse transfer news                 | `services/api/__tests__/public.test.ts` — _lists transfer news on the transfers page_                                                                                                                                                                                                                                               |
| 15  | Administrators can edit and retract articles            | `services/api/__tests__/reports.test.ts` — _records a revision when an administrator edits a report_; `services/api/__tests__/public.test.ts` — _retracts a published article and removes it from the public site (Flow E)_; `services/worker/__tests__/phase5.test.ts` — _corrects a published article and keeps it live (Flow E)_ |
| 16  | Failed jobs can be retried                              | `services/api/__tests__/operations.test.ts` — _retries a failed job, resetting its attempts and re-queueing it (FR-OPS-006)_                                                                                                                                                                                                        |
| 17  | Duplicate publication is prevented                      | `services/worker/__tests__/phase5.test.ts` — _is idempotent: republishing never creates a second article (BR-008)_; `packages/validation/__tests__/publication.test.ts` — _reuses an already-live publication instead of creating a second article_                                                                                 |
| 18  | No X integration is required                            | `services/api/__tests__/acceptance.test.ts` — _publishes to the website only — there is no social platform in V1_                                                                                                                                                                                                                   |

## End-to-end flows

SRS §14.3 flows are driven through the real pipeline jobs in
`services/worker/__tests__/e2e-flows.test.ts`, except Flow E, which is an administrative
action and is driven through the HTTP API instead.

| Flow                                  | Where                                                                                                                                                      |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — Normal news publication           | `e2e-flows.test.ts` — _Flow A_                                                                                                                             |
| B — Unverified transfer rumour        | `e2e-flows.test.ts` — _Flow B_                                                                                                                             |
| C — Multiple reports about one story  | `e2e-flows.test.ts` — _Flow C_                                                                                                                             |
| D — Source failure                    | `e2e-flows.test.ts` — _Flow D_                                                                                                                             |
| E — Article correction and retraction | `phase5.test.ts` — _corrects a published article and keeps it live_; `public.test.ts` — _retracts a published article and removes it from the public site_ |

## Security checks

| Requirement                            | Proven by                                                                                                                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| NFR-SEC-003 Admin routes authenticated | `security.test.ts` — _requires an administrator session on every admin endpoint_; _rejects a forged session cookie_                                                                                                                        |
| NFR-SEC-004 Input validation           | `security.test.ts` — _rejects malformed input rather than storing it_                                                                                                                                                                      |
| NFR-SEC-006 Rate limiting              | `security.test.ts` — _rate limits repeated failed logins_                                                                                                                                                                                  |
| NFR-SEC-007 Admin actions audited      | `security.test.ts` — _records administrative actions in the audit log_                                                                                                                                                                     |
| NFR-SEC-008 No secrets in output       | `security.test.ts` — _never returns secrets or credentials in an API response_; _reports source health without exposing credential references_                                                                                             |
| NFR-SEC-009 Sanitization               | `packages/news-sources/__tests__/sanitize.test.ts` (15 cases); `rules.test.ts` — _refuses a draft whose body contains an HTML tag_ and the other `UNSAFE_MARKUP` cases                                                                     |
| SSRF on source URLs                    | `security.test.ts` — _blocks private and loopback source URLs_; _rejects non-http source protocols_; `news-sources.test.ts` — _blocks private/loopback SSRF URLs by default_                                                               |
| FR-WEB-014 Public/admin isolation      | `public.test.ts` — _returns 404 for draft, unpublished, and retracted articles_; _never exposes internal evidence notes through the public article endpoint_; `reports.test.ts` and `stories.test.ts` — _never exposes … on public routes_ |

## What is deliberately not covered

- **No browser-level end-to-end tests.** The Next.js pages are verified by `next build` and
  by the API contract tests behind them, not by driving a browser.
- **No live AI provider call anywhere**, including in CI. Provider wire formats are tested
  against recorded request and response shapes with an injected `fetch`.
- **No load or soak testing.** The NFR performance targets are not measured in V1.
