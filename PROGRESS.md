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

evidence: phase-0-provider-facts read on 29 Dec 2026 on Cloudflare's Workers, Workflows, D1 and pricing pages, GitHub's Actions billing page and Alpaca's paper trading page; results in `docs/40-data-spec.md` section 9

Checklist lines of Phase 0 not ticked: FND-003, FND-004, SEC-001 and OPS-020 wait for a real deploy; FND-006 for the
Owner's phone; FND-008 for the care kit; DBS-001 for the first CI run that has its "never edited" check; TST-007 is a
standing rule, kept by review.

## Created in providers

Every project, database, bucket, token, key, webhook and schedule the build creates is listed here with its provider,
name, purpose and the date. Values are never written here: name the variable.

| Provider | What | Name | Purpose | Date |
| --- | --- | --- | --- | --- |
| GitHub | labels | `needs-you`, `needs-approval`, `needs-decision`, `blocked-external` | the needs-you loop | 29 Dec 2026 |

Nothing exists in Cloudflare yet. The `provision` workflow will create, for preview and production: D1 `pentad-preview`
and `pentad-prod`; R2 `pentad-preview` and `pentad-prod`; Access applications `pentad-preview`, `pentad-preview health`,
`pentad`, `pentad health`; Access policies `pentad owner`, `pentad-preview-health`, `pentad-health`; service tokens
`pentad-preview-health` and `pentad-health`; and the Workers `pentad-preview` and `pentad` with their secrets.

## Needs approval

- ADR-014 (proposed): one service token may read `/api/health`, so that the gates can. Until the Owner says yes, the
  `provision` workflow stops before creating anything, so nothing can be deployed either.

## Blockers

- **Care kit (FND-008): waiting: care kit, Owner's answer.** The `vitalos-care:set-up` skill is not in the build session, and the session was refused access
  to the private repository that holds the kit. Needed: that access, or the kit's files. Until then there is no review
  bot and no weekly care run. The labels and Pulse, the rest of FND-008, are in.
- **Keys.** KICKOFF.md section 1, steps 2 to 8.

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
