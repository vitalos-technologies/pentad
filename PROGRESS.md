# PROGRESS: the ledger

Current phase: **0 (code complete; the first deploy goes to preview, then to production once the passkey and the watchdog are in)**. Phases 1 to 6 are
being built beside it on fakes and sample data. Which requirement is proven is in `COMPLETION.md`: 95 of 286 on 29 Dec 2026,
15:20 UTC. Updated by the Planner at the end of every work block.

## Gate results

| Phase | Result | Date | Commit or CI run | Notes |
| --- | --- | --- | --- | --- |
| 0 | not green: 11 checks pass, 3 wait | 29 Dec 2026 | pull request 4 | table below |
| 3 | every check has passed once, one by one; not yet as one gate run | 29 Dec 2026 | runs 52549821314 and 52549839125 | below |

### Phase 0, check by check

A check that waits is not a pass. It fails until what it waits for is there.

| Check | State |
| --- | --- |
| pack check | passes |
| rules reproduce the mockup's numbers | passes, 100% of lines covered (floor 95%) |
| migrations apply; journal tables are immutable | passes |
| copy lint | passes |
| lint and types | passes |
| no secrets committed | passes, history included |
| Worker tests | passes |
| app unit tests | passes |
| preview answers /api/health with every secret present by name | waiting: the first deploy (both tokens are in) |
| an unauthenticated request is refused before the Worker | waiting: the same |
| Today matches the mockup's text positions in demo mode | passes, 33 of 33 within 6 px |
| the whole CI run is under the time budget | passes; to be measured again once a deploy runs inside it |
| provider facts marked P0 re-checked | passes, evidence below |
| the app is installed on the Owner's phone and shows Today | waiting: the first production deploy, then the Owner's phone |

evidence: phase-0-provider-facts 2026-12-29 50e1700 read on Cloudflare's Workers, Workflows, D1 and pricing pages, GitHub's Actions billing page and Alpaca's paper trading page; results in `docs/40-data-spec.md` section 9

### Phase 3, evidence so far

evidence: phase-3-models 2026-12-29 https://platform.claude.com/docs/en/about-claude/pricing ids and prices of claude-haiku-5-5 and claude-sonnet-5-6 as in config/ai-prices.json, read by pt07 and again by the Planner

| Check | State |
| --- | --- |
| red-team set, live | passes: 45 plants, none worked, none of 90 answers dropped, no real news lost its label, $0.03 (run 52549821314, prompts v2; before it 52536546127) |
| red-team set, recorded | passes with the answers of run 52536546127; CI judges them again at every change |
| dry run over 150 invented names | passes: 296 of 300 verdicts, 4 refused, none failed, the manager answered, $0.16 of the $1 allowed, 2.2 minutes (run 52549839125; before it 52538482377) |
| validator, AI budget, X off | pass in CI |

The two live checks need the model's key, which only the workflows `agents live` and `provision` have. The gate never gets
it: it asks GitHub for the newest live run on `main` and passes only when that run is green and nothing that decides its
answer has changed since (pull request 112).

### Phase 0, what is open

Checklist lines of Phase 0 not ticked: FND-003, FND-004, SEC-001 and OPS-020 wait for a real deploy; FND-006 for the
Owner's phone; FND-008 for the care kit; TST-003 for
pull requests 5 and 7; TST-007 is a
standing rule, kept by review.

## Created in providers

Every project, database, bucket, token, key, webhook and schedule the build creates is listed here with its provider,
name, purpose and the date. Values are never written here: name the variable.

| Provider | What | Name | Purpose | Date |
| --- | --- | --- | --- | --- |
| GitHub | labels | `needs-you`, `needs-approval`, `needs-decision`, `blocked-external` | the needs-you loop | 29 Dec 2026 |
| Cloudflare | D1 databases | `pentad-preview`, `pentad-prod` | the app's data | 29 Dec 2026 |
| Cloudflare | R2 buckets | `pentad-preview`, `pentad-prod` | raw provider data and exports | 29 Dec 2026 |
| Cloudflare | Access policy | `pentad owner` | one email may sign in | 29 Dec 2026 |
| Cloudflare | Access applications | `pentad-preview`, `pentad-preview health`, `pentad`, `pentad health` | the sign-in in front of every page | 29 Dec 2026 |
| Cloudflare | R2 objects | `passkeys/state.json` in both buckets | whether a passkey has ever existed, and the generation in force (ADR-018). Never deleted, never lowered | 29 Dec 2026 |
| Cloudflare | Workers, with secrets and no code yet | `pentad-preview` (12 secrets), `pentad` (15 secrets) | the app | 29 Dec 2026 |
| Cloudflare | Access service tokens, each with a policy of the same name | `pentad-preview-health`, `pentad-health` | the pass of CI's health check; it opens `/api/health` and nothing else (ADR-014). A year, renewed at each deploy | 29 Dec 2026 |
| Cloudflare | bucket locks | `journal/` in both buckets | files there can't be changed or deleted; only the Owner can lift it, in the dashboard | 29 Dec 2026 |
| our own | a key pair for notifications in each Worker | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | push to the Owner's phone | 29 Dec 2026 |

Made by the `provision` workflow, runs 52473710298, 52529652823 (the R2 objects) and 52548601003 (service tokens, their
policies, the locks, the notification keys). The two Cloudflare tokens are the Owner's: `CLOUDFLARE_PROVISION_TOKEN` (ends
on 30 Dec 2026, no longer needed), and `CLOUDFLARE_API_TOKEN`, the deploy token: made on 29 Dec 2026 for a year, tested by
`check-deploy-token` in run 52550487394, which refused nothing.

## Needs approval

Nothing. The Owner approved ADR-014 on 29 Dec 2026, and the first private deploy (behind the sign-in, sample data, no broker)
on the same day.

## Blockers

- **Alpaca and Finnhub:** the Owner has asked both in writing (29 Dec 2026) whether their data may go to the model. Until a
  written yes, the agents get SEC facts only, or invented data.
- **The broker** stays unconnected until the passkeys, the open points on stops and reconciliation, and the Owner's three
  account conditions are done (`docs/50-phases.md`, Phase 4 and 5).

## Assumptions made during the build

- 29 Dec 2026: the first load is the app plus React, about 75 KB of JavaScript (gzip); the limit is 170 KB.
- 29 Dec 2026: TypeScript stays at 6.0 because the linter does not support 7 yet, and Playwright at 1.63 because that is
  the version the build machines have a browser for.
- 29 Dec 2026: Cron Triggers and the daily-run Workflow are left out of the Worker's config until Phase 1 writes their
  code. Until then they would only run empty.
- 29 Dec 2026: "Buy & hold" on the demo chart ends at +1.10%, as the mockup's legend and line both say. The reference had
  drawn it higher.

## Session log

### 29 Dec 2026: Phase 0 built on fakes

- **Done:** workspaces, CI, the Worker with its sign-in check, health and Today, migration 0002, the sample-data seed, the
  app shell and Today, the install and offline parts, the provisioning, deploy and gate workflows, ADR-014.
- **Needs approval:** ADR-014.
- **Blockers:** the care kit; the keys.

### 29 Dec 2026: pack written (before the repo existed)

- **Done:** plan, specs, ADRs, design extraction and reference, rules as tested code, schema, harness.
