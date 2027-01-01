# ADR-020: The practice evenings run in production's own database

Status: accepted, 29 Dec 2026, decided by the Planner with the Broker and Security seats. Reversible until the first of them.

**Context.** Phase 4 ends with ten evenings that publish on real data before any broker is connected (`docs/50-phases.md`). To
publish, an evening has to know an account, so it is given a pretend one: $100,000 in cash and nothing held. Real data with
the agents runs only in production, because only that Worker may hold the keys. What an evening writes stays for good: the
journal is insert-only. So nothing it writes may later be taken for the real account's.

**Decision.** They run in `pentad-prod`, and leave nothing there that could be mistaken (`services/worker/src/run/dry-run.ts`):

- **Only the steps candidates, manager and publish run,** and a report. There is no snapshot, no line, no loss day and no segment, so no
  pretend sum is ever a close, a start or a baseline.
- **Proposals carry the mode "dry".** An order can only be "paper" or "live" and must have its proposal's mode, and a passkey's
  proof likewise. The database holds both, so none can be confirmed or ordered, whatever the code does. The screens
  show the mode in use only, none can be approved and so none counts in a limit, and no message goes to the phone about them.
- **Their calls are stored as not opened,** so none is ever graded. Publish compares a name with its last *opened* call. The
  first real Buy after a practice Buy is therefore opened and gets its grade.
- **They end for good when a real account was ever connected:** an order, an evening that read what is held, or any snapshot. A
  broker that was connected at noon and taken away again counts too. Such an evening does nothing and says so.
- **They need all four settings:** `APP_ENV` production, `DATA_SOURCE` live, `BROKER` fake, `TRADING_MODE` paper.
- Stop all trading works in them as in any other.

The first evening under the settings that the Owner then decides on counts as well (31 Dec 2026: the ten hold one kind of evening, by the
`rules_hash` and the `prompt_version` that each stores). The pretend account holds nothing, so at the last close it was worth what it is worth now, and
the day's loss can be measured without an earlier evening.

**Why no second database.** One was considered, marked as a rehearsal, with production bound to it until the go. It would keep
the two apart, but the list of names, the price history, the passkeys and the pins would all have to be made again on the day
of the go. And it would not settle the question: between the go and the start of the trial, real evenings run in that database
anyway. So whatever decides about real money has to count from the trial's own start in any case (ADR-009).

**Consequences.** The research and the calls of these evenings are on the screens as any other evening's; only proposals are
not. The Phase 4 report has to show those, because the Owner decides on them: after each
evening `reports/practice/<date>.md` in R2 lists them all, and says that they were practice. `<date>-for-review.md` beside it is
a version without prices, to be passed on.
