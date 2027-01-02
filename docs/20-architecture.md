# Architecture

How Pentad is put together, and the limits it is designed inside. The Owner's constraint: "I struggle with compute",
so nothing here needs a machine he runs.

## 1. Parts

| Part | Runs on | Job |
| --- | --- | --- |
| `apps/web` | the phone's browser; files served by the Worker's assets binding | the 20 screens |
| `services/worker` API | Cloudflare Worker (Hono) | reads for the screens; the Owner's actions (approve, skip, confirm, cancel, pin, alert, kill switch) |
| `services/worker` crons | Cron Triggers | start the daily run; poll order state; check price alerts; re-arm stops; monthly universe refresh; daily backup |
| `services/worker` daily run | Cloudflare Workflow | collect, check, research, manage, gate, propose, notify |
| `services/worker` Intelligence Engine | Cloudflare Workflow | collect news, filings and figures through the day, beside the daily run (ADR-037, `docs/36-intelligence.md`) |
| D1 | Cloudflare | everything the app reads and the journal |
| R2 | Cloudflare | raw provider payloads, daily journal manifests, D1 exports, the passkey generation (ADR-018) |
| Access | Cloudflare Zero Trust | one policy: the Owner's email. Nothing is reachable without it |
| `packages/core` | wherever it is imported | pure rules: indicators, signals, sizing, risk gate, grading, validators, formatting |

One Worker, three kinds of entry point (`fetch`, `scheduled`, the Workflow class). One D1 database per environment
(`pentad-preview`, `pentad-prod`). One R2 bucket per environment.

## 2. The daily run as a Workflow

```
cron 21:15 Europe/London (two UTC crons; the handler checks London time, so summer and winter both fire once)
  -> create run row (idempotency key = London date)
  -> step calendar        is the US market open today? what closed when?
  -> step prices          daily bars for every name (batched); retry until today's bar is there
  -> step news            Alpaca news since last run; Finnhub backup for names with none
  -> step filings         SEC: new filings; facts for names that filed
  -> step events          earnings dates, analyst changes, economic dates
  -> step technicals      code, all names
  -> step sheets          build and hash a fact sheet per name per agent
  -> steps research[i]    Fundamentals and Sentiment per name, in batches of 10 names; reuse when the hash is unchanged
  -> step candidates      rank; build the manager's shortlist
  -> step manager         one call
  -> step loss_check      measure the day's loss against the limit
  -> step publish         risk gate on every proposed action; write calls, proposals, blocks
  -> step notify          push "Proposal ready" / "Research complete"
```

- **ARC-001** · P1 · The daily run is a Cloudflare Workflow whose steps are idempotent and retried independently; a step that exhausts its retries marks the run `degraded` with the reason, and later steps that can still run do.
- **ARC-002** · P1 · A run is keyed by its London date; starting a run that already exists resumes it and never creates a second.
- **ARC-003** · P1 · The run starts at 21:15 Europe/London all year: crons fire at 20:15 and 21:15 UTC and the handler starts the run only when London's clock reads 21:15.
- **ARC-004** · P1 · On a day the US market is closed, the run covers coins only, carries stock verdicts forward, proposes no stock trades and says so on the Daily run screen.
- **ARC-005** · P3 · Research steps work through names ten at a time; one step makes at most 39 model calls, repeats included, with at most 4 in flight. The research of the whole universe takes less than 20 seconds of CPU in a test on made-up answers, so a step of ten stays far under Cloudflare's 30.

## 3. Limits designed for (re-check in Phase 0; values in `docs/40-data-spec.md` section 9)

| Limit | Value planned against | How the design stays inside |
| --- | --- | --- |
| Worker CPU time | 30 s default per invocation | pure maths is small; network waiting does not count; batches per step |
| Worker memory | 128 MB | never hold or parse a payload over 8 MB whole; SEC `companyfacts` (large) is not used, `companyconcept` is |
| Requests per run, calls to D1 and R2 included | 10,000 by default; set to 50,000 | a first evening makes 9,500 or more (`docs/60-capacity-and-budgets.md` section 2); steps, not loops, do the fan-out |
| D1 size | 10 GB on the paid plan | daily bars and text only; raw payloads go to R2; `docs/60-capacity-and-budgets.md` has the growth sum |
| D1 statement time and size | short statements, batches of 50 rows | no long transactions; batch API |
| Workflows steps | far under the included monthly steps | about 60 steps a run |

- **ARC-006** · P0 · A payload larger than 8 MB is streamed to R2 and never parsed in the Worker; a test asserts the guard. One exception, for the Intelligence Engine: a file it reads row by row while it comes in, and never holds whole.
  GDELT's files are up to 8 MB zipped and 25 MB open; the rule is there because a Worker has 128 MB, and one row at a time needs none of it. Such a file isn't stored; above 24 MB zipped, 80 MB open or 4 MB for one row it is refused.
- **ARC-007** · P0 · Every environment value is typed in one `Env` interface and validated at start-up; a missing secret fails the health check by name, never by value. A wrong setting stops every API route but the health check and turning the kill switch on, and stops every buy a scheduled job would propose or place (`whyNoBuys`); protective stops still run.

## 4. Environments

| Name | Worker | Data | Access | Trading |
| --- | --- | --- | --- | --- |
| local | `wrangler dev` | local D1 file, demo fixture or recorded payloads | none needed | fake broker |
| preview | `pentad-preview` | `pentad-preview` D1 | Owner only | fake broker, always |
| production | `pentad` | `pentad-prod` D1 | Owner only | fake broker until the Owner's go on Phase 4, then Alpaca paper until Phase 10 |

- **ARC-008** · P0 · `DATA_SOURCE` is `demo` (the mockup's fixture), `recorded` (payloads saved in the repo for tests) or `live`; tests never call a real provider.
- **ARC-009** · P0 · `BROKER` is `fake` or `alpaca`, and `TRADING_MODE` is `paper` or `live`; `live` is refused at start-up unless `LIVE_UNLOCK` holds the value set in Phase 10.

## 5. Foundations (Phase 0)

- **FND-001** · P0 · The repo builds with pnpm workspaces; `make setup`, `make test`, `make lint`, `make gate PHASE=0` work on a clean clone.
- **FND-002** · P0 · CI runs on GitHub-hosted runners on every pull request that is not a draft: the quick set (pack check, core tests, schema check, copy lint, secrets scan) on every change, and lint, types, Worker, app and browser tests as the changed paths need (`scripts/lanes.mjs`); a database change runs everything before it merges, and everything runs once a night; `gate-result` is the one required check, and the whole run finishes in under 5 minutes.
- **FND-003** · P0 · A merge to `main` deploys the Worker to preview and then to production, once every check on that same commit is green; the same can be started by hand from `main`; `.github/deploy-expected` says where anything deploys, by a merge or by hand: `off` until the Owner says yes to the first one, `preview` stops there so that somebody can look first, `on` goes on to production; with D1 migrations applied before the code that needs them.
- **FND-004** · P0 · Cloudflare Access protects every route of both environments with a policy that allows only the Owner's email; an unauthenticated request never reaches the Worker, and the Worker also verifies the Access token on every API call.
- **FND-005** · P0 · `/api/health` reports the build, the migration level, each secret's presence by name and each provider's last success, with no secret values. The look at the balance (ADR-041) doesn't count as one of Alpaca's: it would hide that prices have stopped.
- **FND-006** · P0 · The app shell loads on a phone, installs to the home screen, and shows the Today screen from the demo fixture, matching the mockup.
- **FND-007** · P0 · `scripts/pack_check.mjs` passes: every requirement id is unique and is in `COMPLETION.md`, every screen has a mockup, a spec and a reference page, every phase has a gate file, every link between docs resolves.
- **FND-008** · P0 · The Vitalos care kit and Pulse reporting are installed (`vitalos-care:set-up`; `.pulse/`), and the labels `needs-you`, `needs-approval`, `needs-decision`, `blocked-external` exist.

## 6. Why not the usual stack

See `docs/adr/`: ADR-001 (Cloudflare only), ADR-002 (TypeScript, no Python), ADR-003 (D1, not Supabase), ADR-005 (Workflows
for the run). The short version: the work is about 600 web calls and some arithmetic once a day. The Owner's compute
trouble on other projects came from self-hosted CI, Docker database stacks and shared VMs, none of which this needs.
