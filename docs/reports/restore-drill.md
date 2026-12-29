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

Use `preview` first, then the same with `production`. Both only read what is in use.

| Step | Do | Good when | Way back |
| --- | --- | --- | --- |
| A1 | Make the one-day Cloudflare token of the runbook's step 2 and put it in the terminal, where it is not stored | the token is shown once | delete the token |
| A2 | `node scripts/restore_export.mjs check preview` | "the export of … restores: … After it, the journal adds up" | nothing was changed |
| A3 | `node scripts/restore_export.mjs sql preview /tmp/pentad.sql` | "Written. It is not in force anywhere yet" | `rm /tmp/pentad.sql` |
| A4 | `cd services/worker`, then `npx wrangler d1 create pentad-restore` | it is new; a name that is taken stops here | delete `pentad-restore` in the dashboard |
| A5 | `npx wrangler d1 execute pentad-restore --remote --file /tmp/pentad.sql` | it ends without an error | the same |
| A6 | Count `runs`, `orders` and `switch_events` in both databases, as the runbook's step 3 shows | equal, but for rows that came after the export, and one more `switch_events` row for each account in the restored one: "Stop all trading" | nothing was changed |
| A7 | `rm /tmp/pentad.sql`. For part B keep `pentad-restore` and the token; otherwise delete both | they are gone from the dashboard | none needed |

Stop at the first step that isn't good, and tell the Planner what it said. A fault here means the exports can't be relied on, so it
comes before everything else.

## Part B: preview runs on the restored database

Preview has sample data and a pretend broker, so no order can come of it. It finds its database by name, in
`services/worker/wrangler.jsonc`. The old one, `pentad-preview`, stays as it is throughout.

| Step | Do | Good when | Way back |
| --- | --- | --- | --- |
| B1 | The Owner opens preview, Agents, "Stop all trading" | it says trading is stopped | not needed: preview trades nothing real. "Resume" asks for a passkey |
| B2 | **The Owner raises preview's passkey number by one:** Cloudflare, R2, `pentad-preview`, `passkeys/state.json`, download, change only `generation`, upload under the same name | the file shows the new number | **none.** The number never goes down (ADR-018). Passkeys and codes made on preview before no longer count. Production has a file of its own and isn't touched |
| B3 | A session's pull request: `database_name` for preview becomes `pentad-restore`, and so does the database's name in five lines of `scripts/test/cloudflare.test.mjs`, which hold it so that nobody switches by accident. Merged like any other | the deploy to preview is green | B6 |
| B4 | Open preview: Today, Portfolio, Agents | the pages open; Agents says trading is stopped, though step B1 was after the export: the restore stops it by itself | B6 |
| B5 | Try to resume with an old passkey, if preview had one | refused | nothing was changed |
| B6 | A pull request that takes B3 back | the deploy is green, and preview shows what it showed before B3 | not needed |
| B7 | Delete `pentad-restore` and the token in the dashboard | they are gone | none; nothing uses them any more. Never delete `pentad-preview` or `pentad-prod` |

What is done on preview between B3 and B6 is lost at B6. While preview's deploy is red, production isn't deployed either: if B3 is red,
do B6 at once and look for the cause afterwards. The merge in B3 also deploys production, with its own database and no change to it.

## What the drill does not prove

- **The comparison with the broker** (OPS-011, "reconcile"): preview's broker is pretend. It can be tried only once Alpaca's paper account is
  connected, and then it is a drill of its own.
- **D1's own Time Travel.** It writes over the live database, so it isn't practised.
- **`gate:drill-restore`.** It stays "not built": it waits for the weekly check of the newest export inside the Worker. This drill shows by
  hand, once, what that check will show every week.

## The Owner's decision

May preview's passkey number be raised for part B? It costs preview's passkeys, if there are any, and nothing in production. Without
a yes, part A is done alone and part B waits.
