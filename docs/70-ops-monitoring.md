# Ops and monitoring

Pentad runs unattended. This page is how it notices trouble, tells the Owner, and recovers. What to do by hand is in
`docs/80-runbook.md`.

## 1. What is watched

| Signal | Bad when | Tells the Owner by |
| --- | --- | --- |
| Daily run | not started by 21:25 UK, or not finished by 22:15 UK, or failed | push "Daily run incomplete" and a needs-you issue after two misses |
| Run quality | degraded with more than 10% of names missing a price | push with what was missing |
| Orders | an order open with no broker state for 5 minutes in market hours | safety push |
| Stops | a position without a working stop for 10 minutes in market hours | safety push, kill switch on |
| Reconciliation | an unexplained difference for two polls | safety push, kill switch on, needs-you issue |
| Providers | a provider failing for two runs | line in the weekly report; needs-you issue after three |
| Spend | AI cap reached, or an evening that cost more than `AI_DAILY_TELL_USD` ($1.00); Cloudflare alert | line on the Daily run; needs-you issue if repeated |
| Journal | manifest chain does not verify | safety push, kill switch on |
| Backups | no export for 36 hours, the last weekly look at one found a fault, or no such look for 15 days | needs-you issue |
| The look at the live version | no good one for 3 hours, counted from the first that was ever told | line on Agents; push after 12 hours, once a day |
| The amounts on the screens | the nightly comparison found two that do not agree (ADR-028) | line on Agents; push once a night, without a figure |

How it stands: `services/worker/src/ops/watchdog.ts` looks at every row on the five-minute cron, and at the whole
journal once a night at 03:20 UTC. The every-minute cron looks whether the watchdog itself still runs. What stops trading does so
where it is found. A journal record that was changed stops trading; an evening that was not sealed, or a file that is not on record,
can also come from a step that was cut off, so it is told every day until it is put right and stops nothing. A nightly look that
stays away for more than a day is told every day, and so is a watchdog that has never once finished. In the
same night it asks the screens that show money for their figures and holds them against the journal and each other
(`ops/money-agrees.ts`); the row in `job_runs` says which screens differed and no figure. A difference is told and stops nothing. In the
same night the Worker tries to change and to delete a file made for that under the lock on `journal/`; when it can, the Owner is
told and the journal counts as not normal. A Cloudflare spending alert is Cloudflare's own, set in its dashboard.

**From outside:** a look is made after each deploy, every hour, and by hand. The hour is kept by the workflow `hourly`, which waits without a machine
and then starts the look and itself again; GitHub's own timer can come late or not at all, and only begins a broken row again. The workflow `live version` asks Cloudflare whether the version that is live is the one
we deployed, for preview and production, and whether the settings that belong to no version are as `services/worker/wrangler.jsonc`
has them: who else may read the log, the addresses, the timers. It reads what is live and every deployment since the last good look. Which one is ours is written down on GitHub by whatever makes a new one:
a deploy, provision, copy-keys and a rollback. Its log says "ours" or "not ours" and nothing else; when it is not ours, one needs-you issue is opened, in
words that give nothing away. A setting the deploy token may not read is said as "not looked at". The nightly ci run is red when no look
ended well in the last six hours. What to do: `docs/80-runbook.md`, "The live version is not ours".

A look that ended well for both environments also tells production so (ADR-014), and one that found something, or could not find out, does not. On live
data the watchdog misses that word, as the table says.

**The needs-you issues** are opened by the same run (`scripts/needs_you.mjs`), because it runs outside Cloudflare and so also
notices the day when nothing runs there. It reads production's `/api/health` and opens one issue when
- the app gives no report for three minutes, or says for so long that its database does not answer: an issue of its own, held back by no other, with a new comment at every look that still gets no answer. When Cloudflare gives the check no pass, or its sign-in turns the check away, the app was not asked: that is no such issue. When it has been so for an hour there is one that says what is known: the check can't get in, so perhaps the Owner can't either;
- the app says that a setting is wrong;
- the watchdog has not looked for an hour;
- two evenings in a row had no run that ended with a result;
- the comparison with the broker is bad, or the backups are: no export for 36 hours, a fault found in the newest, or two weekly looks missed;
- a provider or the AI budget is still bad a day after it turned bad, which is its third evening;
- the deploy token ends within thirty days;
- the look itself could not be made three times in a row, for example because that token is gone.

For all but the first the issue always says the same, as it is public: open Pentad and look at Agents. There is one of it at a time, and at most one a day. While a
deploy is on its way it is not asked; the next hour does it. What to do: `docs/80-runbook.md`, "Pentad asks you to look at Agents".

- **OPS-001** · P8 · A watchdog cron checks each row of the table every 5 minutes and acts as it says; the watchdog's own heartbeat is checked by a second scheduled trigger so a dead cron is noticed.
- **OPS-002** · P8 · `/api/health` shows each signal's state; the Agents screen shows a single line when anything is not normal.
- **OPS-003** · P8 · Logs are structured, carry the run id and step, and never contain a secret, a key, an Access token or a full provider payload.
- **OPS-004** · P8 · Errors are reported with their run id and step to Workers' own logs and analytics; no third-party error service is added without the Owner's word.
- **OPS-005** · P8 · Pulse (`.pulse/STATUS.md`) is updated when the project's stage or health changes, without any figure of the account. The weekly report stays in R2 (ADR-013), and the Owner hears of it in the app.

Every line in the Worker's logs goes through `services/worker/src/log.ts`: one JSON object that says which part speaks, with the run
and the step where there is one, and an error's name without its message. Lint refuses any other way to write one. What ends a
Workflow's step for good is in the log with its run and step; each single try is in Cloudflare's own list of the Workflow's steps,
which only the Owner's Cloudflare account can open.

## 2. Backups and recovery

- **OPS-010** · P8 · D1 is exported to R2 daily; the Worker checks the newest export once a week; CI builds an export of every table up again at each change; and before the Phase 8 gate a person builds the real file up once, with its row counts and the journal chain (`docs/reports/restore-drill.md`, part A). The gate asks for the weekly check and for that line.
  On Sundays, and every night after a fault until it holds again, the night's export job also looks at the file it has just made: whether it is whole, holds as many rows of each table as it
  says, and has the last ten evenings' journal rows as their manifests name them. `/api/health` shows the result (`export_check`), and
  the Owner is told of a fault. That look builds no database, so it does not stand in for the restore of the gate: `docs/80-runbook.md`.
- **OPS-011** · P8 · The recovery order is documented and drilled: turn the kill switch on, restore the database, reconcile with the broker (the broker is the truth for positions and cash), verify the journal, turn the switch off.
- **OPS-012** · P8 · A deploy can be rolled back to the previous version in one command, and migrations are written so the previous code still runs (add before use, remove after).

## 3. Change control

- **OPS-020** · P0 · Every change reaches production through a pull request with green CI; the deploy applies migrations first. A deploy to production stops while an evening's run is near or going on (`docs/80-runbook.md`).
- **OPS-021** · P9 · From the start of the paper trial, a change to rules, prompts, models or limits is labelled `trial-change`, needs the Owner's word and starts a new segment (`docs/55-evaluation-protocol.md`).
  CI holds to it from the day in `config/trial.json` on: a pull request that changes one of these, that day, or anything else ADR-009
  freezes is red without the label (`scripts/trial_change.mjs`). The label only says that the Owner was asked.
- **OPS-022** · P8 · A monthly chore list (universe rebuild check, key age, dependency updates, central-bank dates for the Calendar) is in the runbook and produces a needs-you issue only when something needs the Owner.

## 4. Drills (Phase 8 gate)

- **OPS-030** · P8 · Kill-switch drill, restore drill, provider-down drill (each provider in turn) and missed-run drill are scripted, and their results are written to `docs/reports/drills.md`. The three that need nobody run in CI, in Cloudflare's test runtime with a pretend broker: preview's sample data starts no run and stores no stop. The restore is done by hand, on preview.
