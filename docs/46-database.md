# Database

Cloudflare D1 (SQLite). The first migration is `packages/db/migrations/0001_init.sql`; this page is its contract.
ADR-003 explains why D1 and not Supabase.

## 1. Conventions

- Ids are ULIDs as text. Times are UTC ISO 8601 text. London dates are `YYYY-MM-DD` text.
- Money is an integer number of cents. Prices and quantities are decimal text, and all arithmetic on them goes through
  `packages/core/decimal` (BigInt, scale 9). No floating-point sums of money anywhere.
- A universe member says where its name came from (`name_source`: `alpaca`, `finnhub` or `symbol`). Null means not known, and
  is treated like `finnhub`: not for the model.
- Every table that belongs to an account has `account_id`. Version one has one account; nothing else about more users
  is built (ADR-007).
- State is the latest event: a proposal's or order's status is read from its newest `*_events` row.

## 2. The kinds of table

| Kind | Tables | Rule |
| --- | --- | --- |
| Provider data | `universe_members`, `raw_fetches`, `bars_daily`, `news_items`, `news_symbols`, `sec_filings`, `company_facts`, `earnings_events`, `analyst_recs`, `economic_events`, `coin_stats`, `list_reads` (each answer of a provider's list, `files` null when it could not be read whole, migration 0018 and ADR-024) | append-only by trigger (migration 0011): UPDATE, DELETE and any insert that clashes with an existing row abort, REPLACE and OR IGNORE included. Only a universe's `valid_to` is set, once. Nothing is pruned (docs/40 section 8). Readers take the newest row with `fetched_at <= as_of` |
| Owner state | `watchlist_items` (the first five), `followed_names` (the rest of the watchlist), `saved_news`, `price_alerts`, `move_watches`, `reminders`, `notifications`, `push_subscriptions`, `push_deliveries`, `notification_settings` (which kinds of message are muted, migration 0021), `idempotency_keys` | ordinary rows, may change |
| Working rows | `ai_spend` | one a model call, written with its worst cost before the call; `settled_micro` is set once, and triggers keep the rest of the row and the row itself |
| | `broker_rounds` | one an account: when the round over the orders started, ended and last went well |
| | `signals` | one a watched thing: how it stands and since when, written over at every look (migration 0016) |
| Intelligence Engine | `intel_fetches`, `intel_articles`, `intel_mentions`, `intel_counts`, `intel_insiders`, `intel_events`, `intel_macro`, `intel_moods`, `intel_readings`, `intel_reports`, `intel_shadow_days`, `intel_shadow_trades` (migration 0027, ADR-037) | added and never changed: triggers refuse UPDATE and DELETE, and a test refuses `REPLACE` in the engine's code. No part of the journal or its manifests |
| | `intel_notices` (migration 0029, ADR-045) | what official bodies published: title, first lines, address, the office's time and ours. Added and never changed: triggers refuse UPDATE and DELETE. Only Market news and Sources read it |
| | `intel_stories`, `intel_findings`, `intel_alert_prefs`, `intel_quiet_hours` | written over: a story grows, a finding is closed, the Owner's settings |
| Newsroom | `intel_news_sheets`, `intel_news_articles`, `intel_news_decisions`, `intel_news_drops`, `intel_news_notes` (migration 0031, ADR-042) | added and never changed: triggers refuse UPDATE and DELETE. An article is published when its row in `intel_news_decisions` says so; a correction is a row in `intel_news_notes`. Only the newsroom and its page read them |
| Journal | `publications`, `value_lines`, `value_corrections`, `runs`, `run_events`, `job_runs`, `fact_sheets`, `agent_calls`, `verdicts`, `candidates`, `calls`, `rejected_actions`, `proposals`, `proposal_events`, `risk_reviews`, `owner_actions`, `orders`, `order_events`, `fills`, `external_events`, `equity_snapshots`, `trial_segments`, `grades`, `switch_events`, `loss_days`, `incidents`, `incident_ends`, `listed_splits`, `listed_events`, `journal_manifests`, `passkeys`, `passkey_challenges`, `passkey_uses`, `passkey_removals`, `passkey_questions`, `passkey_codes`, `passkey_codes_typed`, `passkey_resets`, `passkey_reset_cancels`, `saved_lists` (every version of a saved watchlist, a removal without a name, migration 0020; nothing that researches, proposes or buys reads it), `limit_changes` (the Owner's own limits, migration 0025; not in force yet, ADR-033) | append-only by trigger; UPDATE, DELETE and any insert that clashes with an existing row abort, REPLACE and OR IGNORE included |

Rules about approval are held by triggers as well as by code (RSK-002):

- An `entry` or `exit` order needs a proposal of the same account, name and side that was not blocked, has a `confirmed`
  event and is not closed.
- An `entry` buys; an `exit` or a `stop` sells. A `stop` needs no proposal. An `external` order, made in Alpaca's own
  app, is free.
- A `confirmed` event needs a proposal that exists, was not blocked and is not closed, and whose newest event is not
  `failed_recheck` or `blocked`.
- A quantity in `proposals`, `orders` and `fills` is plain decimal text above zero, with at most nine places
  (migration 0008).
- A proposal says whether it was made for paper or live; one without that is refused.
- An `entry` or `exit` order has exactly its proposal's type, quantity, as text, prices, highest cost and mode.
- A `confirmed` event directly follows an `approved` one, and needs a passkey's proof for that very proposal, used in the same
  write (ADR-018, migration 0012).
- Turning the switch off needs a used passkey proof for the stop that is in force (RSK-023).
- A proposal ends once and sends one order at most. The confirmation and its order may go in one batch, in that order.

An incident (APP-240, migration 0019) is a row in `incidents` when code first saw it and one in `incident_ends` when code saw it was over.
The same thing is one incident until it is over, and an end needs its incident, comes once and never before it was seen. `about` is the
id of what set it off. The record is for reading: neither the switch nor the risk gate ever asks it.
Every minute, beside the round, `broker/incidents.ts` compares it with the journal and the notices and writes what is missing: trading stopped, the daily loss
limit, a holding without a stop-loss, stop-losses that could not be read, a watch that is late. One that failed to be written comes with the
next look, with the time it was seen. One that had been over for more than a day before the record saw it keeps none.

Passkeys (ADR-018) are held the same way:

- A passkey made without a proof is refused once the account has ever had one, removed ones included. Any other needs a proof given for
  adding one, used in the same write, or a reset that was asked for 24 to 48 hours ago, not cancelled, and
  whose code is still the one in force; each allows one.
- A reset needs the code in force: the one typed back last, of the account and generation, that no reset has used up.
- A challenge is used once. Its use is written in the same batch as the decision it proves, and is refused unless the challenge
  and the passkey belong together (account, host, generation), the passkey is not removed and the time has not run out.
- `passkey_challenges` holds the questions of migration 0007's four purposes, `passkey_questions` those that came later.
- `passkey_codes` holds a recovery code's hash and never the code; it counts from its row in `passkey_codes_typed` on.

The Owner's limits (ADR-033, migration 0025) are held the same way:

- A row begins at the value before it, in the same account and mode, and the first at the file's value. It stays within the ends and steps, and none is older than the one before.
- A raise needs a passkey's proof for exactly that limit, from and to, in the same mode, used in the same write. It counts no sooner than 12 hours later, and none is written while trading is
  stopped. Lowering needs no proof.
- While a raise waits, only the row that ends it may follow. Once it has counted, no such row is taken.
- `runs.limits_json` is empty until the evenings go by these limits.

`v_order_status` puts `filled` above every other end and takes the filled quantity and price from the newest event that
has them, so a part fill that is then cancelled is still seen.

## 3. Requirements

- **DBS-001** · P0 · Migrations are numbered SQL files applied by `wrangler d1 migrations apply`; a migration is never edited after it has merged, and CI applies all of them to an empty database on every run. A lower number may come into main after a higher one and is applied then, so the check also runs them in the order in which they came into main and fails when that makes another database.
  Numbers may be missing: 0019 to 0026 are kept for work that merges after 0027. Wrangler applies whatever file isn't in its list yet, so a lower number that comes later still runs, after the higher one; a test shows it.
  After each deploy the health gate compares the whole list of names with the files, and says which one the database is without. The hourly look does the same for production, with the files of the commit that is live.
- **DBS-002** · P0 · A schema test loads the migrations into SQLite and checks every journal table in the list above rejects UPDATE and DELETE. A row without its primary key is refused on each of them as well (migration 0028): SQLite takes a text key without a value, and the seal names rows by it.
- **DBS-003** · P1 · Whatever feeds a fact sheet, a check, a proposal, a grade, the value line or the replay reads provider data through helpers in `storage/` that take `as_of`, or a universe version or a day. A test forbids selecting from those tables anywhere else. A helper that wants the newest on purpose, for a screen or a job, is allowed only by name, with its reason, on the list in `services/worker/test/point-in-time.test.ts`.
- **DBS-004** · P1 · Writes of provider data use D1's batch API in groups of at most 50 statements. What must be written together (publish, approve, confirm, the switch) goes in one batch however long, because half of it would be the worse fault. A slow-query log records any over 200 ms.
- **DBS-005** · P4 · Views `v_proposal_status`, `v_order_status`, `v_run_status` and `v_switch_state` give the current state from events; the API reads the views, never recomputes status in code.
- **DBS-006** · P4 · A journal table gains columns only by a new migration that adds nullable columns; it never loses or rewrites one.
  A new journal table is announced first: its name stands under `announced` in `config/journal-tables.json` in a version that is live before the migration comes, and the
  migration's pull request moves it to `tables`. The evening's seal names every journal table, and a version that doesn't know one would call that seal false after a way back (OPS-012).
  An announced table is checked and sealed like the others, as long as it is there with its guards against changing, deleting and replacing; a name nobody has announced stays a fault.
- **DBS-007** · P8 · A daily job (03:20 UTC) exports the database to R2 and records size and row counts in its `job_runs` row. The Worker reads its own tables page by page, because Cloudflare's export stops every query while it runs and needs a token that can rewrite the database. The file keeps the row numbers, which the journal's manifests count by; the weekly report shows D1's size and says so when it is over 2 GB (the limit is 10 GB).
  Three tables of the Intelligence Engine go in without their rows, because they are the largest and R2 holds what they are made of (`intel/gdelt/`): `intel_articles`, `intel_mentions` and `intel_counts`. A restored database has them empty, and no job fills them again yet.
- **DBS-008** · P0 · Seed data for local work and previews comes from `packages/shared/fixtures/demo.json` through one seed script; production is never seeded with sample data.

## 4. Size

Expected growth is small: about 55,000 bar rows for new days, about 200,000 more because a name's 500 days are stored
again after each dividend (estimate: 100 names, four a year), and 110,000 news rows a year, a few hundred journal rows a day. The
Intelligence Engine is by far the largest: about 8,000 rows and 3.3 MB a day, measured on 300 of GDELT's files,
and about 10,000 rows and 7.5 MB a day of hourly readings, measured on 150 invented names. Fact
sheet bodies and raw payloads live in R2. `docs/60-capacity-and-budgets.md` has the sum.
