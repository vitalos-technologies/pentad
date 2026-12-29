# Runbook

For the Owner, or a session acting for him, when something needs doing by hand. Commands assume the repo root.
Every step that changes anything in production is one the Owner asked for or one this page pre-approves.

## Stop everything, now

1. In the app: Agents, "Stop all trading", confirm. Or: `pnpm ops switch on --reason "<why>"`.
2. What happens: open Pentad orders that are not protective stops are cancelled; nothing new can be proposed, approved
   or sent; resting stops stay at Alpaca. Nothing is sold.
3. To sell something anyway, use Alpaca's own app. Pentad will record it as "Outside Pentad".
4. Turning it back on is the Owner's tap on the Agents screen.

## The daily run did not happen

1. `GET /api/health` and the Daily run screen: which step stopped, and why.
2. `pnpm ops run resume --date <YYYY-MM-DD>` resumes the same run; it never creates a second one.
3. If it is past the next US open, do not resume: the next run will carry forward. Note it in `PROGRESS.md`.

## An order looks wrong

1. Turn the kill switch on.
2. `pnpm ops reconcile` prints the journal's view and Alpaca's view side by side.
3. Alpaca is the truth for positions and cash. Record the difference as a correction row (never edit a journal row).
4. Open a needs-you issue with both views. The switch stays on until the Owner turns it off.

## A provider is down or changed

1. The run degrades by itself; check what was missing on the Daily run screen.
2. If a provider's format changed: fix the adapter, add the new payload to the recorded fixtures, re-run the adapter's
   tests. Raw payloads are in R2, so nothing was lost.
3. If a free tier changed: update `docs/40-data-spec.md` section 9 and report under "Needs approval" if money is needed.

## A key leaked or is suspected

1. Kill switch on.
2. The Owner rotates the key at the provider (the agent never asks for the new value in chat: the Owner puts it in
   with `wrangler secret put <NAME>` or in GitHub's `pentad` environment, never in an issue: issues are public, ADR-013).
3. Check `owner_actions` and Alpaca's activity log for anything unexpected. Switch off when clean.

## Restore the database

1. Kill switch on.
2. `pnpm ops restore --from <r2 key> --to <scratch db>`; verify row counts and `pnpm ops verify-journal`.
3. Point production at the restored database only on the Owner's word (it replaces data).
4. Reconcile with Alpaca, then switch off.

## Change a limit or a rule

1. It is an Owner decision. Write the ADR, change `config/trading.json`, label the pull request `trial-change`.
2. During the paper trial this starts a new segment.

## Monthly chores (first Saturday)

- Read the universe rebuild's diff; more than 20% change waits for the Owner.
- Check that the model ids in `.env.example` are still offered and their prices in `config/ai-prices.json` still hold.
- Check key ages, dependency updates, the next year's central-bank dates in `config/economic-events.json` (December).
- Read the weekly reports' spend lines against `docs/60-capacity-and-budgets.md`.

## Where things are

| Thing | Place |
| --- | --- |
| Current state | `PROGRESS.md`, `.pulse/STATUS.md`, `/api/health` |
| Reports | `docs/reports/`, R2 `reports/` |
| Raw payloads | R2 `raw/` |
| Journal manifests | R2 `journal/` |
| Exports | R2 `backups/` |
