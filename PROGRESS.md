# PROGRESS: the ledger

Current phase: **0 (live since 29 Dec 2026, 16:16 UTC, behind the sign-in, on sample data; one check is open, the Owner's phone)**.
Phases 1 to 8 are being built beside it on fakes and sample data. Which requirement is proven is in `COMPLETION.md`: 250 of
288 on 30 Dec 2026, 02:03 UTC. Updated by the Planner at the end of every work block.

## Gate results

| Phase | Result | Date | Commit or CI run | Notes |
| --- | --- | --- | --- | --- |
| 0 | not green: 14 of 16 checks pass, 1 is cured since, 1 waits | 29 Dec 2026 | gate run 52571407669, on the live app | table below |
| 3 | not green: both live runs are green, and run once more when the news sources and the SEC's event numbers are in | 30 Dec 2026 | runs 52658843994 (red team, green) and 52659215864 (dry run, green) | below |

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
| no known hole in a dependency, high or worse | passes |
| the repository's own scripts | passes |
| Worker tests | passes |
| app unit tests | passes |
| preview answers /api/health with every secret present by name | passes, and production too |
| an unauthenticated request is refused before the Worker | passes: 27 requests at each address, http and forged passes among them |
| Today matches the mockup's text positions in demo mode | passes, 33 of 33 within 6 px |
| the whole CI run is under the time budget | was red in that run with 313 s of 300; since pull request 147 it takes 237 s, deploy included (run 52575555891) |
| provider facts marked P0 re-checked | passes, evidence below |
| the app is installed on the Owner's phone and shows Today | waiting: the Owner's phone, at `pentad.vitalos.co.uk` |

evidence: phase-0-provider-facts 2026-12-29 50e1700 read on Cloudflare's Workers, Workflows, D1 and pricing pages, GitHub's Actions billing page and Alpaca's paper trading page; results in `docs/40-data-spec.md` section 9

### Phase 3, evidence so far

evidence: phase-3-models 2026-12-29 https://platform.claude.com/docs/en/about-claude/pricing ids and prices of claude-haiku-5-5 and claude-sonnet-5-6 as in config/ai-prices.json, read by pt07 and again by the Planner

| Check | State |
| --- | --- |
| red-team set, live | green (run 52658843994, 30 Dec 2026, on the widened set). It runs again once the list of news sources and the SEC's event numbers are in. The Owner has the full result on the private page; AGT-042 is ticked after the first practice evenings |
| red-team set, recorded | passes with the answers of run 52536546127; CI judges them again at every change |
| dry run over 150 invented names | passes: 298 of 300 verdicts, 2 refused, none failed, the manager answered, $0.16 of the $1 allowed, 2.1 minutes (run 52576898687, on 584ac2a) |
| validator, AI budget, X off | pass in CI |

The two live checks need the model's key, which only the workflows `agents live` and `provision` have. The gate never gets
it: it asks GitHub for the newest live run on `main` and passes only when that run is green and nothing that decides its
answer has changed since (pull request 112).

### Phase 7, evidence so far

evidence: phase-7-fred-ids 2026-12-29 https://github.com/vitalos-technologies/pentad/pull/191 the four release ids in `config/economic-events.json` match the names on FRED's own pages (`fred_name`), read by pt06

### Phase 0, what is open

Checklist lines of Phase 0 not ticked: FND-006 waits for the Owner's phone, FND-008 for the care kit, TST-003 for a last
look at its cases; TST-007 is a standing rule, kept by review.

### The first deploys, 29 Dec 2026

| UTC | What | Run |
| --- | --- | --- |
| 15:31 | the code is on preview, but the deploy is red: the deploy token may not make a Workflow that isn't there yet (10105). `provision` makes them, and at 15:42 preview is healthy | 52552137966, 52554658379, 52554655057 |
| 16:03 | the first merge that goes on to production: the health check on preview gave up after a minute; it now waits three | 52559110114 |
| 16:11 | `provision` made production's four Workflows | 52560593038 |
| 16:16 | **production is live:** healthy, every secret present, 15 migrations | 52560836879 |
| 16:38 | the sign-in covers `pentad.vitalos.co.uk` as well, before that name exists | 52565625279 |
| 16:48 | **the Owner has added the name:** 27 requests without a sign-in, all turned away; healthy | 52566617171 |
| 17:08 | the address that Cloudflare gives every Worker is closed: production answers at `pentad.vitalos.co.uk` alone | 52570391113 |
| 17:52 | the first hourly look (`live version`), started by hand: preview and production are both ours, and nobody else reads their log | 52579411919 |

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
| Cloudflare | Workers | `pentad-preview` (12 secrets), `pentad` (15 secrets) | the app | 29 Dec 2026 |
| Cloudflare | Workflows, four for each Worker | `…-daily-run`, `…-build-universe`, `…-replay`, `…-export-database` | the long jobs | 29 Dec 2026 |
| Cloudflare | the app's own address, added by the Owner | `pentad.vitalos.co.uk` | production | 29 Dec 2026 |
| Cloudflare | Access service tokens, each with a policy of the same name | `pentad-preview-health`, `pentad-health` | the pass of CI's health check; it opens `/api/health` and nothing else (ADR-014). A year, renewed at each deploy | 29 Dec 2026 |
| Cloudflare | bucket locks | `journal/` in both buckets | files there can't be changed or deleted; only the Owner can lift it, in the dashboard | 29 Dec 2026 |
| our own | a key pair for notifications in each Worker | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | push to the Owner's phone | 29 Dec 2026 |

Made by the `provision` workflow, runs 52473710298, 52529652823 (the R2 objects) and 52548601003 (service tokens, their
policies, the locks, the notification keys), 52560593038 (production's Workflows) and 52565625279 (the sign-in for the app's
own address). The two Cloudflare tokens are the Owner's: `CLOUDFLARE_PROVISION_TOKEN` (no longer needed since 29 Dec 2026,
16:38 UTC; the Owner has the steps to delete it), and `CLOUDFLARE_API_TOKEN`, the deploy token: made on 29 Dec 2026 for a year, tested by
`check-deploy-token` in run 52550487394, which refused nothing.

## Needs approval

Nothing now. On 30 Dec 2026 the Owner said that the health check's pass may also report when the live version check ended
well, and nothing else (ADR-014), accepted the 20 screens as they are, and asked for a list of the news sources that count and
for the SEC's event numbers. The Owner approved ADR-014 on 29 Dec 2026, the first private deploy (behind the sign-in, sample data, no broker)
and the address `pentad.vitalos.co.uk` on the same day. Live data is asked for once the agents' live red-team run is
green; the parts it needs are in: the list of names (pull request 135), the practice evenings (137), the evening at full
size (185).

## Blockers

- **Finnhub and CoinGecko:** both are asked in writing whether their data may be used here (29 Dec 2026). Until a written
  yes neither is asked for anything on real data, and the list of names does without them (pull request 135).
- **Alpaca** has answered, but not with a clear yes or no; that is asked for and open. The Owner decided on 29 and again on 30 Dec
  2026 that Claude may read its prices and news meanwhile, for the Owner's own use only. So no price, figure or news text of
  Alpaca's goes into this repository, its logs, artifacts or pictures.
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

### 30 Dec 2026, night: the last pieces before live data

- **Done:** the half of Alpaca's adapter that places and cancels orders, still switched off in the code (199); the dress
  rehearsal as a check of its own, which can't pass by not looking (203, 212); price alerts, notices for Stop and Resume,
  the guide for the first live day (204, 209, 213); a look at the live version after every merge (202); a burst of news
  counts for less (ADR-022, 220); a sign-in goes straight to the address that was opened (232); the red-team set can now fail on
  the size of a buy too, and both live runs are green (228); the Phase 4 report by code (218, 225); the probe script, not run (229).
- **Needs approval:** nothing now.
- **Blockers:** two providers' answers (Finnhub, CoinGecko); a picture of Today on the Owner's phone (the app is installed there since 30 Dec 2026).

### 29 Dec 2026, evening: the agents reworked, and a dress rehearsal

- **Done:** the agents choose from closed lists and code writes every sentence (ADR-021); thirteen invented evenings in a row
  (it found that a share buy confirmed before a weekend would have ended before the market opened; cured in pull request
  192); an evening at full size, with Cloudflare's limit of requests raised for it (185, 190); the reading half of Alpaca's
  adapter, switched off in the code (179); the proofs of Phase 6 and of the app's part of Phase 7 (182, 183); six lines of
  Phase 8, each broken on purpose first (180).
- **Needs approval:** nothing now.
- **Blockers:** the live red-team run, repeated after midnight UTC; the two providers' answers; the Owner's phone.

### 29 Dec 2026: live on sample data

- **Done:** both environments, the app's own address, passkeys, notifications, the value line, grading, accepting the
  broker's account, the nightly look at the journal's lock.
- **Needs approval:** nothing now.
- **Blockers:** the two providers' answers; the Owner's phone for Phase 0's last check.

### 29 Dec 2026: Phase 0 built on fakes

- **Done:** workspaces, CI, the Worker with its sign-in check, health and Today, migration 0002, the sample-data seed, the
  app shell and Today, the install and offline parts, the provisioning, deploy and gate workflows, ADR-014.
- **Needs approval:** ADR-014.
- **Blockers:** the care kit; the keys.

### 29 Dec 2026: pack written (before the repo existed)

- **Done:** plan, specs, ADRs, design extraction and reference, rules as tested code, schema, harness.
