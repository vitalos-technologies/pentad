# PROGRESS: the ledger

Current phase: **0 (code complete on fakes; waiting for keys)**. Updated by the build agent at the end of every work block.

## Gate results

| Phase | Result | Date | Commit or CI run | Notes |
| --- | --- | --- | --- | --- |
| 0 | not green: 11 checks pass, 3 wait | 29 Dec 2026 | pull request 4 | table below |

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
| preview answers /api/health with every secret present by name | waiting: Actions secrets, then the provision workflow, then a deploy |
| an unauthenticated request is refused before the Worker | waiting: the same |
| Today matches the mockup's text positions in demo mode | passes, 33 of 33 within 6 px |
| the whole CI run is under the time budget | passes; to be measured again once a deploy runs inside it |
| provider facts marked P0 re-checked | passes, evidence below |
| the app is installed on the Owner's phone and shows Today | waiting: the first production deploy, then the Owner's phone |

evidence: phase-0-provider-facts 2026-12-29 50e1700 read on Cloudflare's Workers, Workflows, D1 and pricing pages, GitHub's Actions billing page and Alpaca's paper trading page; results in `docs/40-data-spec.md` section 9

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
| Cloudflare | Workers, with secrets and no code yet | `pentad-preview` (8 secrets), `pentad` (11 secrets) | the app | 29 Dec 2026 |

Made by the `provision` workflow, run 52473710298. Not made: the service tokens `pentad-preview-health` and `pentad-health`
and the two Access policies of the same names. Cloudflare refused them (HTTP 403, code 1010); until they exist the health
check waits, nothing is deployed, and `/api/health` lets in the Owner alone. The two Cloudflare tokens are the Owner's:
`CLOUDFLARE_PROVISION_TOKEN` (one day), and `CLOUDFLARE_API_TOKEN`, still to be made.

## Needs approval

Nothing. The Owner approved ADR-014 on 29 Dec 2026.

## Blockers

- **Keys.** KICKOFF.md section 1, steps 1 to 9.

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
