# The restore drill: a plan, not yet run

For the Phase 8 gate (OPS-010, OPS-011, OPS-030). **Nothing here has been done.** Part A may start once the first nightly export is
there. Part B needs the Owner's yes first, because one of its steps can't be taken back. Production is never touched in either part.
What to do in a real case is in `docs/80-runbook.md`, "Restore the database"; this drill follows it.

| Part | What it proves | What it changes | Who |
| --- | --- | --- | --- |
| A. Beside | the newest export builds up again, the counts agree and the journal adds up | nothing in use; one new database that is deleted after | the Owner, on a computer |
| B. In use | the app really runs on a restored database, with all trading stopped, and comes back | preview for as long as the drill takes, and preview's passkey number for good | the Owner and a session together |

## Before the start

- The first export exists: made at 03:20 UTC. `check` in step A2 says so, or "There is no export yet".
- Nobody else merges a deploy during part B. The Planner holds the train.
- What is written down after it is the day, the export's time, "the counts agreed" or not, and what went wrong. No figure (ADR-013).

## Part A: beside the live database

Use `preview` first. Then the same with `production` in A2 and A3, and **`pentad-restore-prod`** as the name in A4 to A7: two copies, two
names, so that preview can never be pointed at production's data. Both only read what is in use.

| Step | Do | Good when | Way back |
| --- | --- | --- | --- |
| A1 | Make the one-day Cloudflare token of the runbook's step 2 and put it in the terminal, where it is not stored | the token is shown once | delete the token |
| A2 | `node scripts/restore_export.mjs check preview` | "the export of … restores: … After it, the journal adds up" | nothing was changed |
| A3 | `node scripts/restore_export.mjs sql preview /tmp/pentad.sql` | "Written. It is not in force anywhere yet" | `rm /tmp/pentad.sql` |
| A4 | `cd services/worker`, then `npx wrangler d1 create pentad-restore-preview` | it is new; a name that is taken stops here | delete it in the dashboard |
| A5 | `npx wrangler d1 execute pentad-restore-preview --remote --file /tmp/pentad.sql` | it ends without an error | the same |
| A6 | Count `runs`, `orders` and `switch_events` in both databases, as the runbook's step 3 shows | equal, but for rows that came after the export, and one more `switch_events` row for each account in the restored one: "Stop all trading" | nothing was changed |
| A7 | `rm /tmp/pentad.sql`. Delete `pentad-restore-prod` in any case. Keep `pentad-restore-preview` and the token only when part B follows at once | they are gone from the dashboard | none needed |

Stop at the first step that isn't good, and tell the Planner what it said. A fault here means the exports can't be relied on, so it
comes before everything else.

## Part B: preview runs on the restored database

**When:** begin after 04:00 UTC and finish B9 before 21:00 UK on the same day. At 21:15 an evening's run would seal the journal, and at 03:20
the export would be made, both from the restored database. A seal is locked and can't be taken back.

On sample data the screens answer from the sample and not from the database, so they would look good on an empty one too. For the drill
preview therefore runs on `DATA_SOURCE` `recorded`: the screens read the database, no provider is asked, and the broker stays the
pretend one, which preview can't change. No order can come of it. The old database, `pentad-preview`, stays as it is after step B4.

**What has to be found again** are two marks. The first is set before the export and must be there afterwards; the second is set after it
and must be gone. Only the right database shows both.

| Step | Do | Good when | Way back |
| --- | --- | --- | --- |
| B1 | A session's pull request: `DATA_SOURCE` for preview becomes `recorded` | the deploy to preview is green; the Watchlist opens and shows five names | B9 |
| B2 | The Owner, on preview: **mark one**, swap the first two names of the Watchlist. Then make a passkey and write its recovery code down. Don't stop trading | both are there after the page is loaded again | swap them back |
| B3 | The export now, not at night: Cloudflare, Workflows, `pentad-preview-export-database`, start it with `{"londonDate": "<today>"}`. Then steps A2 to A6 with that export | as in part A; row by row the same count, `owner_actions` and `passkeys` included | as in part A |
| B4 | The Owner, on preview: **mark two**, swap the last two names of the Watchlist | they are swapped | swap them back |
| B5 | **The Owner raises preview's passkey number by one:** Cloudflare, R2, `pentad-preview`, `passkeys/state.json`, download, change only the number behind `generation` and never `passkey_has_existed`, upload under the same name. Look at the bucket's name twice: **not `pentad-prod`**. Delete the downloaded file | the file shows the new number | **none.** The number never goes down (ADR-018). See "What it costs" |
| B6 | A session's pull request: `database_name` for preview becomes `pentad-restore-preview`, and so does the database's name in five lines of `scripts/test/cloudflare.test.mjs`, which hold it so that nobody switches by accident | the deploy to preview is green | B9 |
| B7 | Open preview's Watchlist and Agents | **the first two names are swapped and the last two are not.** Agents says that trading is stopped, although nobody stopped it: the restore did | B9 |
| B8 | Agents, "Resume", with the passkey of step B2 | refused, and trading stays stopped | nothing was changed |
| B9 | A pull request that takes B1 and B6 back | the deploy is green, and preview shows the sample again | not needed |
| B10 | Delete `pentad-restore-preview` and the token in the dashboard | they are gone | none; nothing uses them any more. Never delete `pentad-preview` or `pentad-prod` |

- **Portfolio** answers with an error on preview while it runs on `recorded`: the sample's row of holdings has no prices in it. It is not
  part of the drill and says nothing about the restore.
- **What it costs:** the passkey of step B2 and its recovery code stop counting. The next passkey on preview then needs the repair by hand
  ("No passkey left, and no recovery code" in the runbook), which takes a day. Production has a file of its own and isn't touched.
- While preview's deploy is red, production isn't deployed either: if B1 or B6 is red, do B9 at once and look for the cause afterwards. Each of
  these merges also deploys production, with its own database and no change to it.

## What the drill does not prove

- **The comparison with the broker** (OPS-011, "reconcile"): preview's broker is pretend. It can be tried only once Alpaca's paper account is
  connected, and then it is a drill of its own.
- **D1's own Time Travel.** It writes over the live database, so it isn't practised.
- **That the next export is good as well.** The Worker checks the newest one every week, and CI builds an export of every table up again
  at each change. `gate:drill-restore` asks for the weekly check and for the line that part A leaves in `PROGRESS.md`:
  `evidence: phase-8-restore-by-hand <yyyy-mm-dd> <commit or link>`.

## The Owner's decision

May preview's passkey number be raised for part B? The Owner is asked when the drill has a date. Without a yes, part A is done alone and part B waits.

## Tried so far

On the build's own machine, in Cloudflare's test runtime, with preview's settings, `recorded` and preview's sample rows: the settings are
accepted; Today, Watchlist, Agents, Orders and the passkeys answer from the database; mark one is saved and survives the sample rows that
each deploy writes again; and an export made after it, built up again, holds the swapped names and stops all trading. The two changes of B1
and B6 pass the script tests. Nothing was done at Cloudflare.

**Looked up, so that nobody has to again (29 Dec 2026).** The Worker could rebuild the file by itself in a Durable Object, a private SQLite of up to
10 GB that takes our whole schema, but no rollback can cross the deploy that brings one in, and Cloudflare can bring its content back for 30
days. Statements of 100 KB and 30 seconds of computing time are the limits there and in D1, and 400,000 rows took 4 seconds here.
