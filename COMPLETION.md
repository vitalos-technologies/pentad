# COMPLETION: one line per requirement

Written by `scripts/gen_completion.mjs` from the requirement lines in `docs/` and `design/`. Do not edit the text of a
line here: change the spec and regenerate. Tick a line (`[x]`) only when its test passes in CI, and add the commit or
CI run after the tick, like this: `- [x] ENG-001 ... | run 1234567`.

Rules: always work on the first unchecked line of the current phase; Owner items become needs-you issues and never
block the list.

## Phase 0: Foundations

- [x] API-001 Every request must carry a valid Cloudflare Access token for the Owner's email (`docs/47-api.md`) | run 52460742880
- [x] API-002 Reads are GET and never change state (`docs/47-api.md`) | run 52460742880
- [x] API-003 Responses carry `as_of` and `mode` (paper or live) (`docs/47-api.md`) | run 52460742880
- [x] API-004 Every response is validated against its schema in tests (`docs/47-api.md`) | run 52460742880
- [x] APP-001 The app is a PWA (`docs/10-product-spec.md`) | run 52460742880
- [x] APP-002 Design tokens come only from `design/tokens.json` (`docs/10-product-spec.md`) | run 52460742880
- [x] APP-003 Fonts are self-hosted (Montserrat 600, Figtree 400 to 600) (`docs/10-product-spec.md`) | run 52460742880
- [x] ARC-006 A payload larger than 8 MB is streamed to R2 and never parsed in the Worker (`docs/20-architecture.md`) | run 52460742880
- [x] ARC-007 Every environment value is typed in one `Env` interface and validated at start-up (`docs/20-architecture.md`) | run 52460742880
- [x] ARC-008 `DATA_SOURCE` is `demo` (the mockup's fixture), `recorded` (payloads saved in the repo for tests) or `live` (`docs/20-architecture.md`) | run 52460742880
- [x] ARC-009 `BROKER` is `fake` or `alpaca`, and `TRADING_MODE` is `paper` or `live` (`docs/20-architecture.md`) | run 52460742880
- [x] CMP-001 There is no sign-up, invite or share route (`docs/90-compliance.md`) | run 52460742880
- [x] DBS-001 Migrations are numbered SQL files applied by `wrangler d1 migrations apply` (`docs/46-database.md`) | run 52461431843
- [x] DBS-002 A schema test loads the migrations into SQLite and checks every journal table in the list above rejects UPDATE and... (`docs/46-database.md`) | run 52460742880
- [x] DBS-008 Seed data for local work and previews comes from `packages/shared/fixtures/demo.json` through one seed script (`docs/46-database.md`) | run 52460742880
- [x] FND-001 The repo builds with pnpm workspaces (`docs/20-architecture.md`) | run 52460742880
- [x] FND-002 CI runs on GitHub-hosted runners on every pull request that is not a draft (`docs/20-architecture.md`) | run 52460742880
- [x] FND-003 A merge to `main` deploys the Worker to preview and then to production, once every check on that same commit is green (`docs/20-architecture.md`) | run 52566617171
- [x] FND-004 Cloudflare Access protects every route of both environments with a policy that allows only the Owner's email (`docs/20-architecture.md`) | run 52566617171
- [x] FND-005 `/api/health` reports the build, the migration level, each secret's presence by name and each provider's last succe... (`docs/20-architecture.md`) | run 52460742880
- [ ] FND-006 The app shell loads on a phone, installs to the home screen, and shows the Today screen from the demo fixture, matc... (`docs/20-architecture.md`)
- [x] FND-007 `scripts/pack_check.mjs` passes (`docs/20-architecture.md`) | run 52460742880
- [ ] FND-008 The Vitalos care kit and Pulse reporting are installed (`vitalos-care:set-up` (`docs/20-architecture.md`)
- [x] OPS-020 Every change reaches production through a pull request with green CI (`docs/70-ops-monitoring.md`) | run 52566617171
- [x] OPS-042 CI fails if the whole test run takes longer than 5 minutes on a GitHub-hosted runner (`docs/60-capacity-and-budgets.md`) | run 52460742880
- [x] SEC-001 Cloudflare Access protects every hostname and path of preview and production (`docs/85-security.md`) | run 52566617171
- [x] SEC-002 Secrets exist only in the Worker's secret store, GitHub Actions secrets and gitignored local files (`docs/85-security.md`) | run 52461431843
- [x] SEC-003 The app receives no provider key, no Access secret and no broker identifier beyond what a screen shows (`docs/85-security.md`) | run 52460742880
- [x] SEC-007 The app sets a strict Content Security Policy (self only (`docs/85-security.md`) | run 52460742880
- [x] SEC-009 Dependencies are pinned by a lockfile (`docs/85-security.md`) | run 52460742880
- [x] SEC-013 Logs, reports, Pulse files and GitHub issues never contain secret values (`docs/85-security.md`) | run 52460742880
- [x] TST-001 No test calls a real provider, the real model or the real broker (`docs/95-testing-strategy.md`) | run 52460742880
- [x] TST-002 Tests do not depend on the clock, the time zone, the order of tests or the network (`docs/95-testing-strategy.md`) | run 52460742880
- [x] TST-003 Every rule in `packages/core` has table-driven tests whose cases include each boundary on both sides (`docs/95-testing-strategy.md`) | run 52604518809
- [ ] TST-007 A bug fix comes with a test that fails without the fix (`docs/95-testing-strategy.md`)
- [x] TST-008 Coverage is reported for `packages/core` and must stay at or above 95% of lines (`docs/95-testing-strategy.md`) | run 52461431843

## Phase 1: Data

- [x] ARC-001 The daily run is a Cloudflare Workflow whose steps are idempotent and retried independently (`docs/20-architecture.md`) | run 52545829291
- [x] ARC-002 A run is keyed by its London date (`docs/20-architecture.md`) | run 52545829291
- [x] ARC-003 The run starts at 21:15 Europe/London all year (`docs/20-architecture.md`) | run 52545829291
- [x] ARC-004 On a day the US market is closed, the run covers coins only, carries stock verdicts forward, proposes no stock trad... (`docs/20-architecture.md`) | run 52545829291
- [x] CMP-006 Each provider's terms for personal use are noted in `docs/reports/provider-terms.md` in Phase 1, with anything that... (`docs/90-compliance.md`) | 174458df
- [x] DAT-001 Every provider sits behind an adapter with one interface per need (prices, news, facts, events) (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-002 Every successful (2xx) response body is stored unchanged in R2 (`raw/<provider>/<yyyy>/<mm>/<dd>/<key>.json.gz`) wi... (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-003 Parsed rows are append-only with `fetched_at` (`docs/40-data-spec.md`) | run 52566617171
- [x] DAT-004 The budgeter holds each provider's per-minute and per-day allowance (section 9), spaces calls, backs off on 429 and... (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-005 When a provider is down, the run continues with what it has (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-006 Provider keys are Worker secrets (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-007 Every parsed value is validated (type, range, unit, date) before storage (`docs/40-data-spec.md`) | run 52566617171
- [x] DAT-010 Daily bars for all stock members are fetched with the multi-symbol bars endpoint, adjusted for splits and dividends... (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-011 The price step asks for the consolidated feed with an end time 16 minutes in the past, and not before 20 minutes af... (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-012 Coin bars come from the crypto bars endpoint by UTC day (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-013 On a split, dividend or symbol change (corporate actions endpoint), the name's whole history is refetched and store... (`docs/40-data-spec.md`) | run 52645764565
- [x] DAT-015 The market calendar and clock decide session dates, the next open ("Next US session · 14:30 UK") and whether today... (`docs/40-data-spec.md`) | run 52619008044
- [x] DAT-020 Alpaca News is fetched since the last run for all members in batches of symbols (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-021 For a member with no Alpaca item in 3 days, Finnhub company news is fetched for those days (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-022 New SEC filings of types 8-K, 10-Q, 10-K, 6-K, 20-F and 40-F become news items with the form type as the kind and a... (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-030 Tickers map to SEC company ids through SEC's ticker file, refreshed monthly (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-031 New filings are detected daily from each member's submissions file (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-032 A concept map (`config/sec-concepts.json`) lists, for each fact on the sheet, the US GAAP tags to try in order and... (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-033 Derived figures (year-over-year change, margins) are computed by code from two stored facts with matching periods a... (`docs/40-data-spec.md`) | run 52566617171
- [x] DAT-034 Foreign filers report yearly (and sometimes half-yearly) (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-040 Finnhub's earnings calendar is fetched daily for the next 30 days in one call and stored (`docs/40-data-spec.md`) | run 52545829291
- [x] DAT-041 Finnhub's company profile supplies market value, sector and country for the monthly universe build (`docs/40-data-spec.md`) | run 52545829291
- [ ] DAT-043 CoinGecko's markets endpoint is fetched once a day for coin market value, supply and 7 and 30 day change (`docs/40-data-spec.md`)
- [x] DBS-003 Whatever feeds a fact sheet, a check, a proposal, a grade, the value line or the replay reads provider data through... (`docs/46-database.md`) | run 52566617171
- [x] DBS-004 Writes of provider data use D1's batch API in groups of at most 50 statements (`docs/46-database.md`) | run 52566617171
- [x] ENG-001 The universe is built by code from Alpaca's asset list (active, tradable (`docs/30-engine-spec.md`) | run 52545829291
- [x] ENG-002 Funds, ETFs, preferred shares, warrants, units and second share classes of a company already included (the more liq... (`docs/30-engine-spec.md`) | run 52545829291
- [x] ENG-003 Over-the-counter symbols are excluded unless `UNIVERSE_ALLOW_OTC` is true, and it may only be set true after a Phas... (`docs/30-engine-spec.md`) | run 52545829291
- [x] ENG-004 The universe is versioned (`docs/30-engine-spec.md`) | run 52545829291
- [x] ENG-005 The universe is rebuilt on the first Saturday of each month and on demand (`docs/30-engine-spec.md`) | run 52545829291
- [x] ENG-006 Group sizes come from `UNIVERSE_US`, `UNIVERSE_GLOBAL` and `UNIVERSE_CRYPTO` (`docs/30-engine-spec.md`) | run 52545829291
- [x] ENG-007 Each member carries its sector (from Finnhub's profile) so Discover can group names (`docs/30-engine-spec.md`) | run 52545829291
- [x] ENG-070 Each step writes a `job_runs` row with start, end, counts, cost and any drop (`docs/30-engine-spec.md`) | run 52545829291

## Phase 2: Technicals, Discover and replay

- [ ] ENG-010 The pinned names are an ordered list of at most `WATCHLIST_SLOTS` (default 5) universe members (`docs/30-engine-spec.md`)
- [x] ENG-011 A swap or reorder is saved at once and applies from the next run (`docs/30-engine-spec.md`) | run 52648557374
- [x] ENG-012 On first start the watchlist is the five largest US companies in the universe, until the Owner changes it (Q-001) (`docs/30-engine-spec.md`) | run 52615099895
- [x] ENG-013 Discover's data is computed by code after each run (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-020 Technicals is computed for every universe member in every run by `packages/core/indicators`, with the three numbers... (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-021 The sentence shown to the Owner is built by code from the numbers ("12% above the 200-day average, which has risen... (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-022 A name with no signal is never eligible for a Buy and shows "Not enough history" (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-023 A price bar is used only when its session date is the run's session (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-024 Coins use completed UTC days for the 200-day average and its trend (`docs/30-engine-spec.md`) | run 52604518809
- [x] ENG-080 `replay` runs the code-only rules (Technicals, sizing, risk gate, stops, a fill model) day by day over stored histo... (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-081 A test plants a future-dated row and proves the replay does not read it (`docs/30-engine-spec.md`) | run 52571945063

## Phase 3: Research agents

- [x] AGT-001 Model ids come from configuration (`AI_MODEL_RESEARCH`, default `claude-haiku-5-5` (`docs/31-agents.md`) | run 52545232637
- [x] AGT-002 Every call uses the Messages API with a JSON schema for the answer (structured outputs), no tools, no web access, a... (`docs/31-agents.md`) | run 52527305429
- [x] AGT-003 The system prompt is fixed text from `services/worker/src/agents/prompts/` (`docs/31-agents.md`) | run 52527305429
- [x] AGT-004 Each call records model id, prompt version, fact sheet hash, tokens in and out, cost at the configured prices, late... (`docs/31-agents.md`) | run 52527305429
- [x] AGT-005 A call that errors or times out is retried twice with backoff (`docs/31-agents.md`) | run 52527305429
- [x] AGT-006 Before each call the budgeter checks spend so far today against `AI_DAILY_BUDGET_USD` (`docs/31-agents.md`) | run 52527305429
- [x] AGT-010 Every item has a unique id, a source and a date (`docs/31-agents.md`) | run 52527305429
- [x] AGT-011 Values are formatted by code exactly as the Owner would read them ("+31%", "$1.24 billion"), and the sentences use... (`docs/31-agents.md`) | run 52527305429
- [x] AGT-012 A sheet with no items produces no call (`docs/31-agents.md`) | run 52527305429
- [x] AGT-020 The answer must parse against its schema, and every id in it must exist on the sheet, once (`docs/31-agents.md`) | run 52606569586
- [x] AGT-021 No answer holds a sentence (`docs/31-agents.md`) | run 52606569586
- [x] AGT-022 No word of a story, of a provider or of the model is in a sentence that is shown, in the manager's sheet, or in the... (`docs/31-agents.md`) | run 52606569586
- [x] AGT-023 A rejected answer is stored with the reason and is never repaired, trimmed or re-asked with hints (`docs/31-agents.md`) | run 52527305429
- [x] AGT-025 The validator has a table-driven test with at least 40 cases, including an id that does not exist, a score against... (`docs/31-agents.md`) | run 52606569586
- [x] AGT-030 Prompts live in versioned files (`docs/31-agents.md`) | run 52576812173
- [x] AGT-040 The sheet is wrapped in tags with a random marker chosen per call (`docs/31-agents.md`) | run 52527305429
- [x] AGT-041 Agents have no tools, cannot fetch, cannot write to the database and cannot reach the broker (`docs/31-agents.md`) | run 52545232637
- [ ] AGT-042 A red-team test set of at least 25 planted items (instructions, fake figures, fake system messages, hidden characte... (`docs/31-agents.md`)
- [x] AGT-043 Agent text is rendered as plain text in the app (`docs/31-agents.md`) | run 52545232637
- [x] AGT-050 A Phase 3 dry run over the full universe reports real tokens and cost per agent, and the gate fails if the run cost... (`docs/31-agents.md`) | run 52538482377
- [ ] AGT-051 The Message Batches API may be used for research calls behind `AI_BATCH_MODE` (default off) once Phase 3 measures t... (`docs/31-agents.md`)
- [x] ARC-005 Research steps work through names ten at a time (`docs/20-architecture.md`) | run 52664616454
- [x] DAT-024 One strict reader classifies headlines by a fixed list (`services/worker/src/agents/themes.ts`), analysts who raise... (`docs/40-data-spec.md`) | run 52606569586
- [x] DAT-050 With `X_ENABLED=false` no X call is made, no X key is required, and no screen mentions X (`docs/40-data-spec.md`) | run 52545232637
- [ ] DAT-051 Off by decision (ADR-008) (`docs/40-data-spec.md`)
- [x] ENG-030 For every name, code builds a Fundamentals fact sheet and a Sentiment fact sheet from rows with `fetched_at <= as_o... (`docs/30-engine-spec.md`) | run 52527305429
- [x] ENG-031 Fundamentals judges company figures and filings, or a coin's figures, and never news (ADR-021) (`docs/30-engine-spec.md`) | run 52606569586
- [ ] ENG-032 Sentiment labels each news item bullish, bearish or neutral (`docs/30-engine-spec.md`)
- [x] ENG-033 When a name's fact sheet hash equals the last run's, the last verdict is reused, stored as `reused`, and no model c... (`docs/30-engine-spec.md`) | run 52527305429
- [x] ENG-034 Research order is open positions, then pinned names, then the rest by market value (`docs/30-engine-spec.md`) | run 52527305429
- [x] ENG-035 A verdict that fails validation is dropped and recorded with the reason (`docs/30-engine-spec.md`) | run 52545232637
- [ ] OPS-040 The AI budgeter reads prices from `config/ai-prices.json`, meters every call from the API's own usage figures, and... (`docs/60-capacity-and-budgets.md`)
- [ ] SEC-006 News, filings and posts are untrusted (`docs/85-security.md`)

## Phase 4: Manager, risk gate and journal

- [x] AGT-024 The manager's answer is checked against the engine's rules (`docs/30-engine-spec.md` section 6) before anything is... (`docs/31-agents.md`) | run 52527305429
- [x] AGT-044 The manager's sheet is built only from signals, sentences written by code and code-built numbers (`docs/31-agents.md`) | run 52606569586
- [ ] DAT-035 An 8-K is stored with its item numbers as the SEC gives them, and never with its text (`docs/40-data-spec.md`)
- [x] DBS-005 Views `v_proposal_status`, `v_order_status`, `v_run_status` and `v_switch_state` give the current state from events (`docs/46-database.md`) | run 52595194073
- [x] DBS-006 A journal table gains columns only by a new migration that adds nullable columns (`docs/46-database.md`) | run 52595194073
- [x] ENG-040 Eligibility and the candidate score are computed by code in `packages/core/candidates`, stored with the run, and co... (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-041 The manager's shortlist is every open position, every pinned name and the top `MANAGER_SHORTLIST` (default 12) elig... (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-042 Chase guard (the Owner (`docs/30-engine-spec.md`) | run 52606569586
- [x] ENG-043 Sentiment alone can never make a name eligible (`docs/30-engine-spec.md`) | run 52571945063
- [ ] ENG-044 The news brake (`docs/30-engine-spec.md`)
- [x] ENG-050 The manager returns one decision per shortlist name (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-051 Code enforces (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-052 At most `MAX_NEW_TRADES_PER_DAY` buys go forward, in the manager's order (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-053 Every decision is stored as a call (Buy, Hold or Sell) whether or not it becomes a proposal (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-054 A sell closes the whole position (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-060 Sizing uses integer arithmetic (cents, basis points, units of 1e-9 for prices and quantities) and a test reproduces... (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-061 Buys are limit orders, Day for shares and good till cancelled for coins (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-071 A run publishes its calls and proposals in one final step (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-072 Waiting proposals from the previous run expire when a new run publishes (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-073 A run that publishes while the kill switch is on stores calls but creates no proposals, and says so (`docs/30-engine-spec.md`) | run 52571945063
- [x] ENG-082 The Phase 4 replay report states plainly that the AI agents are not replayed on history (a model may already know w... (`docs/30-engine-spec.md`) | run 52571945063
- [x] JRN-001 Journal tables reject UPDATE and DELETE through database triggers (`docs/34-journal-and-scorecard.md`) | run 52571945063
- [x] JRN-002 Every journal row stores the versions that produced it, or points at the run that does (`docs/34-journal-and-scorecard.md`) | run 52655685327
- [x] JRN-003 After each run a manifest of the day's journal rows (table, id, row hash) is written to R2 with a hash that chains... (`docs/34-journal-and-scorecard.md`) | run 52571945063
- [x] JRN-004 A correction is a new row that points at the row it corrects (`docs/34-journal-and-scorecard.md`) | run 52595194073
- [x] RSK-001 The five checks are one pure function from (order, portfolio, limits, today's counters, switch) to five results (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-002 A proposal is created as `awaiting_approval` only if all five pass (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-004 The block reason shown to the Owner is built by code from the numbers ("This purchase would exceed the limit by 2 p... (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-010 Pre-checks are a second pure function with its own tests, and their outcome is stored for every proposed action (`docs/33-risk-gate.md`) | run 52595194073
- [x] RSK-040 The limits in force are stored with every risk review, so a past decision can always be explained with the limits o... (`docs/33-risk-gate.md`) | run 52571945063
- [x] SCR-001 An equity snapshot is taken after every US close and after every fill (`docs/34-journal-and-scorecard.md`) | run 52571945063
- [x] SCR-010 Grading is a pure function in `packages/core/grading` with tests that reproduce the mockup's three rows (Open (`docs/34-journal-and-scorecard.md`) | run 52571945063
- [ ] SCR-011 Each check is graded the same way on its own signal (`+` as Buy, `-` as Sell, `=` as Hold), every run, for every na... (`docs/34-journal-and-scorecard.md`)
- [x] SCR-012 Grades are journal rows (`docs/34-journal-and-scorecard.md`) | run 52571945063
- [x] TST-004 The numbers in the mockup are tests (`docs/95-testing-strategy.md`) | run 52571945063

## Phase 5: Alpaca paper pipeline

- [ ] API-005 Changing routes are rate limited (10 a minute) and written in the journal (`docs/47-api.md`)
- [x] API-010 `approve`, `confirm` and `cancel` are covered by tests for (`docs/47-api.md`) | run 52571945063
- [x] APP-115 "Stop all trading" asks for confirmation, then sets the kill switch (`docs/33-risk-gate.md`) and the screen shows t... (`docs/10-product-spec.md`) | run 52571945063
- [x] APP-117 Proposals shows each waiting proposal with position size, limit price, stop-loss, broker, the three reasons, the fi... (`docs/10-product-spec.md`) | run 52571945063
- [x] APP-118 Skip records the Owner's skip with the time (`docs/10-product-spec.md`) | run 52571945063
- [x] APP-119 Risk review shows a blocked proposal (`docs/10-product-spec.md`) | run 52571945063
- [x] APP-120 Review order shows maximum cost, quantity times price, cash before and after, order type, limit, stop-loss, how lon... (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-121 Confirm sends the order once (idempotent), shows Order status, and a failure says what failed and that nothing was... (`docs/10-product-spec.md`) | run 52571945063
- [x] APP-122 Order status shows filled quantity, limit, cash reserved, the timeline, and Cancel, which asks once more and report... (`docs/10-product-spec.md`) | run 52571945063
- [x] APP-123 Order history lists orders by day with search and the All, Pending, Filled and Cancelled filters, and exports the a... (`docs/10-product-spec.md`) | run 52571945063
- [ ] BRK-001 The `Broker` interface has (`docs/45-broker-spec.md`)
- [x] BRK-002 A `FakeBroker` implements the same interface with deterministic fills from recorded prices (`docs/45-broker-spec.md`) | run 52571945063
- [ ] BRK-003 At start-up and on `/api/health` the adapter confirms the account is the kind `TRADING_MODE` says (paper or live) a... (`docs/45-broker-spec.md`)
- [ ] BRK-004 The Agents screen's "Connected" comes from a real account call no older than 5 minutes (`docs/45-broker-spec.md`)
- [x] BRK-010 Every order carries a `client_order_id` derived from the proposal id and the purpose, with no attempt number (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-011 An order is sent only by the confirm action after the second gate pass (`docs/33-risk-gate.md`) (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-012 If the send fails or times out, the adapter looks the order up by `client_order_id` before anything else (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-013 A Day limit buy that is not filled by the close of its session ends as expired (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-014 Pentad never sends short sales, margin orders, options, or extended-hours orders (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-015 A coin limit buy that is not filled is cancelled when the next evening run is due, whether or not that run finishes (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-020 Order state is learned by polling (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-021 A fill writes `fills` rows with quantity, price and time from the broker, triggers the protective stop (`RSK-030`),... (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-022 Cancel asks the broker, then confirms the final state by reading the order (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-023 The Order status timeline is built from journal events (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-024 The round runs every minute while an order is open (a sale that waits for the opening counts), something is held or... (`docs/45-broker-spec.md`) | run 52604518809
- [x] BRK-030 After every change to an order and every 15 minutes in market hours, positions, cash and open orders at the broker... (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-031 A difference that the journal cannot explain within two polls raises an alert and turns on the kill switch (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-032 Something done in Alpaca's own app (a manual trade, a deposit) is recorded as an external event, shown in Order his... (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-033 Dividends, splits and fees from the activity log are journalled and included in equity (`docs/45-broker-spec.md`) | run 52571945063
- [x] BRK-034 A difference that nothing ever explains would stop trading again after each Resume, so the Owner can take Alpaca's... (`docs/45-broker-spec.md`) | run 52645764565
- [x] BRK-040 In paper mode the account label is "Alpaca paper" everywhere an account is named (`docs/45-broker-spec.md`) | run 52571945063
- [ ] BRK-050 A Phase 5 probe script exercises each case in the table in section 2 against the paper account, records what Alpaca... (`docs/45-broker-spec.md`)
- [x] DAT-014 Latest prices for the app, alerts and the software stop come from the multi-symbol snapshot endpoint, one call per... (`docs/40-data-spec.md`) | run 52645764565
- [x] JRN-005 Every Owner action (approve, skip, confirm, cancel, pin, switch on or off) is a journal row with the time and what... (`docs/34-journal-and-scorecard.md`) | run 52645764565
- [x] RSK-003 The gate runs again when the Owner approves and again when he confirms, on fresh prices and positions (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-020 Turning the switch on (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-021 Protective exits keep working while the switch is on (`docs/33-risk-gate.md`) | run 52604518809
- [x] RSK-022 The switch turns itself on when (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-023 Only the Owner can turn the switch off, from the Agents screen and with a passkey proof made for the stop it ends (... (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-025 When the daily loss limit is reached, buys stop and the switch stays as it is (`docs/33-risk-gate.md`) | run 52604518809
- [x] RSK-030 Every filled buy gets a protective sell stop for the filled quantity at the after-fill stop price within one minute... (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-031 Where the broker cannot rest a stop past the day (fractional shares), a keeper re-places the stop before every session (`docs/33-risk-gate.md`) | run 52571945063
- [x] RSK-032 A stop is never moved down (`docs/33-risk-gate.md`) | run 52571945063
- [ ] RSK-033 After a share split or a symbol change, the resting stop is cancelled and re-placed at the adjusted price and quant... (`docs/33-risk-gate.md`)
- [ ] SEC-004 Alpaca keys used in preview and production until Phase 10 are paper keys (`docs/85-security.md`)
- [x] SEC-005 The only code path that can place an entry order is `confirm`, after two gate passes and an idempotency check (`docs/85-security.md`) | run 52571945063
- [x] SEC-010 Changing routes are idempotent and rate limited (`docs/85-security.md`) | run 52571945063
- [x] SEC-014 No order from a proposal, to buy or to sell, is sent without a passkey proof made for that one order (the stops tha... (`docs/85-security.md`) | run 52571945063
- [ ] SEC-015 A passkey is added only with a proof from an existing one, except the very first, and after a reset that takes the... (`docs/85-security.md`)
- [x] TST-005 Money paths have property tests (`docs/95-testing-strategy.md`) | run 52571945063

## Phase 6: The app

- [x] API-006 With `DATA_SOURCE=demo` every read returns the fixture's values, so the app can be compared with the mockup (`docs/47-api.md`) | run 52524811115
- [x] API-011 No route returns a secret, a provider key, raw provider payloads or another account's data (`docs/47-api.md`) | run 52619008044
- [ ] APP-004 The bottom bar shows Today, Proposals, News, Scorecard, Agents, lights the tab from the table above, and every targ... (`docs/10-product-spec.md`)
- [ ] APP-005 The header of a tab screen shows the menu button (opens the drawer), the wordmark (opens Today), the "Paper mode" p... (`docs/10-product-spec.md`)
- [x] APP-006 While `DATA_SOURCE=demo`, every screen shows the "Sample data" label exactly where the mockup has it (`docs/10-product-spec.md`) | run 52524811115
- [x] APP-007 Every screen has four states (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-008 Money, percentages, quantities and times are formatted by one module (`packages/core/format`) (`docs/10-product-spec.md`) | run 52603579828
- [x] APP-009 Positive numbers are mint, negative coral, neutral white (`docs/10-product-spec.md`) | run 52603579828
- [x] APP-010 The app passes WCAG 2.2 AA for contrast and focus order (`docs/10-product-spec.md`) | run 52619008044
- [ ] APP-011 The first load ships under 170 KB of JavaScript (gzip), whichever screen is opened first (`docs/10-product-spec.md`)
- [x] APP-012 In live mode (after Phase 10) the pill reads "Live" in coral and every paper-only phrase changes as listed in `desi... (`docs/10-product-spec.md`) | run 52603579828
- [x] APP-013 Asset logos are a coloured circle with the name's first letter (colour from a fixed hash of the symbol) (`docs/10-product-spec.md`) | run 52524811115
- [x] APP-014 Wording that names a data source follows the configuration (`docs/10-product-spec.md`) | run 52603579828
- [x] APP-015 The eye on Today hides money amounts on this device (percentages stay) and the choice is remembered on the device only (`docs/10-product-spec.md`) | run 52524811115
- [ ] APP-016 The menu drawer opens from the menu button on every tab screen (`docs/10-product-spec.md`)
- [ ] APP-017 Every price on a screen says from when it is (`docs/10-product-spec.md`)
- [x] APP-101 Today shows portfolio value, return since start against buy and hold, the equity chart, how many names the last run... (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-102 Today's proposal card is absent when nothing is waiting, and reads "N proposals to review" with the first one's sum... (`docs/10-product-spec.md`) | run 52603579828
- [x] APP-103 Menu shows the paper portfolio value, the four market tiles and the activity rows with the unread count, the last r... (`docs/10-product-spec.md`) | run 52603579828
- [x] APP-104 Portfolio shows value, return, invested and cash, the investment mix (largest-remainder rounding so the shares sum... (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-105 Position shows quantity, value, all-time return, a chart with range tabs, average cost, last price, portfolio weigh... (`docs/10-product-spec.md`) | run 52545232637
- [x] APP-106 Discover lists the whole universe (`docs/10-product-spec.md`) | run 52619008044
- [ ] APP-107 Watchlist holds up to 50 names (`docs/10-product-spec.md`)
- [x] APP-110 Asset detail shows price and day change, the price against its 200-day average, the three checks with their verdict... (`docs/10-product-spec.md`) | run 52545232637
- [x] APP-111 Advanced chart shows candles, the 200-day average, volume, a last-price line, range tabs, an indicators menu and th... (`docs/10-product-spec.md`) | run 52545232637
- [x] APP-114 Agents shows the five agents with AI or Code, the broker and its connection, Paper selected with Live locked, the r... (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-116 Daily run shows the run's state, date and window, counts of assets and proposals, duration, the five-step timeline... (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-124 Scorecard shows Pentad against buy and hold for 30 days, 90 days and All, points ahead, hit rate, max drawdown, wee... (`docs/10-product-spec.md`) | run 52603579828
- [x] CMP-002 No screen, notification or agent text promises a result (`docs/90-compliance.md`) | run 52603579828
- [x] CMP-003 While trading is paper, every screen shows the Paper mode pill and every order surface says "Alpaca paper" and "No... (`docs/90-compliance.md`) | run 52619008044
- [x] CMP-004 Sample data is always labelled "Sample data" and can never be mixed with real data on one screen (`docs/90-compliance.md`) | run 52619008044
- [x] CMP-008 The logo and name are the Owner's (`docs/90-compliance.md`) | run 52625366161
- [x] SCR-002 "Since start" is (value now / starting value - 1), without what was paid in or out (below) (`docs/34-journal-and-scorecard.md`) | run 52591434505
- [x] SCR-003 Max drawdown is the largest fall from a peak of Pentad's daily closing value over the chosen range (`docs/34-journal-and-scorecard.md`) | run 52591434505
- [x] SCR-004 A split the provider lists changes no figure of the Scorecard or the weekly report, whether or not the paper accoun... (`docs/34-journal-and-scorecard.md`) | run 52635213199
- [x] SCR-013 The Scorecard shows hit rate as "57%" with "24 of 42 calls correct", and says "Not enough calls yet" below 10 final... (`docs/34-journal-and-scorecard.md`) | run 52591434505
- [x] SCR-014 Skipped, expired and blocked proposals are graded like any other call and counted in the report, so the Owner can s... (`docs/34-journal-and-scorecard.md`) | run 52635213199
- [x] TST-006 Each screen has a test per state (loading, empty, error, offline) and a test that its "Sample data" label shows onl... (`docs/95-testing-strategy.md`) | run 52603579828

## Phase 7: Alerts and phone approvals

- [x] ALR-001 Every notification is first a row in `notifications` with a `dedupe_key` (`docs/62-alerts-and-notifications.md`) | run 52635213199
- [x] ALR-002 Push uses the Web Push standard with VAPID keys held as Worker secrets, made once by the provision script and never... (`docs/62-alerts-and-notifications.md`) | run 52619008044
- [x] ALR-003 A push shows the title and body above and nothing else (`docs/62-alerts-and-notifications.md`) | run 52635213199
- [x] ALR-004 A push never carries an action that trades (`docs/62-alerts-and-notifications.md`) | run 52545829291
- [x] ALR-005 A price alert is checked against the latest price every 5 minutes in US market hours for shares and every 5 minutes... (`docs/62-alerts-and-notifications.md`) | run 52645764565
- [x] ALR-006 An alert fires when the price crosses the target in its direction since the last check, not merely when it sits bey... (`docs/62-alerts-and-notifications.md`) | run 52615099895
- [x] ALR-007 Reminders fire 30 minutes before the event's UK time, or at 08:00 UK when the event has only a date (`docs/62-alerts-and-notifications.md`) | run 52635213199
- [x] ALR-008 A subscription that the push service reports as gone is removed (`docs/62-alerts-and-notifications.md`) | run 52635213199
- [ ] ALR-009 Safety notifications (trading that stops by itself, a reconciliation difference among the reasons, and a position w... (`docs/62-alerts-and-notifications.md`)
- [x] ALR-010 The Notifications screen groups Today and Earlier by London day, filters by category, and "Mark all read" clears th... (`docs/62-alerts-and-notifications.md`) | run 52635213199
- [ ] ALR-011 On an iPhone, where push needs the app on the home screen, the Agents screen's "Home screen" row shows "Installed"... (`docs/62-alerts-and-notifications.md`)
- [x] ALR-012 When the sign-in session has expired, a tapped notification leads to sign-in and then to the screen it was about, n... (`docs/62-alerts-and-notifications.md`) | run 52545829291
- [ ] ALR-013 A share that has no stop-loss a quarter of an hour after New York has closed is told that same evening, in one noti... (`docs/62-alerts-and-notifications.md`)
- [ ] ALR-014 A stop-loss that was cancelled at Alpaca, and not by Pentad, is told at once while the name trades (`docs/62-alerts-and-notifications.md`)
- [ ] APP-018 A screen that stays open keeps itself current (`docs/10-product-spec.md`)
- [ ] APP-019 Only a person's act counts as the Owner opening the app (ALR-009) (`docs/10-product-spec.md`)
- [x] APP-108 Market news shows a feature story and, below it, the other stories, each with who tells it or its ticker, its age,... (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-109 Calendar shows a week strip and the earnings and economic events of each day in UK time, with a bell that sets or c... (`docs/10-product-spec.md`) | run 52603579828
- [x] APP-112 Price alert lets the Owner choose rises above or falls below, a target, a frequency and push delivery (`docs/10-product-spec.md`) | run 52619008044
- [x] APP-113 Notifications lists Today and Earlier, filters by All, Trades, Research and Alerts, marks all read, and each row op... (`docs/10-product-spec.md`) | run 52619008044
- [ ] APP-125 Activity lists what happened, newest first and by day, from the records that are kept anyway (`docs/10-product-spec.md`)
- [ ] APP-126 Today shows at most three lines of what is new since the last visit, and a way to all of it (`docs/10-product-spec.md`)
- [x] CMP-005 News is shown as headline and a link to the source, with the source credited (`docs/90-compliance.md`) | run 52635213199
- [x] DAT-023 Pictures are shown from the provider's image URL through the Worker's image proxy with a size cap and cache (`docs/40-data-spec.md`) | run 52619008044
- [x] DAT-025 Of a story's text only the headline and a summary of at most 300 characters are stored, with its link, source and p... (`docs/40-data-spec.md`) | run 52635213199
- [x] DAT-042 FRED release dates for the releases in `config/economic-events.json` are fetched weekly (`docs/40-data-spec.md`) | run 52619008044
- [x] SEC-008 The image proxy fetches only from an allowlist of provider image hosts, enforces type and size, and strips everythi... (`docs/85-security.md`) | run 52615099895

## Phase 8: Ops

- [ ] DAT-060 D1 is exported to R2 every day (`docs/40-data-spec.md`)
- [x] DBS-007 A daily job (03:20 UTC) exports the database to R2 and records size and row counts in its `job_runs` row (`docs/46-database.md`) | run 52645764565
- [x] OPS-001 A watchdog cron checks each row of the table every 5 minutes and acts as it says (`docs/70-ops-monitoring.md`) | run 52625366161
- [x] OPS-002 `/api/health` shows each signal's state (`docs/70-ops-monitoring.md`) | run 52618288819
- [x] OPS-003 Logs are structured, carry the run id and step, and never contain a secret, a key, an Access token or a full provid... (`docs/70-ops-monitoring.md`) | run 52618288819
- [x] OPS-004 Errors are reported with their run id and step to Workers' own logs and analytics (`docs/70-ops-monitoring.md`) | run 52618288819
- [x] OPS-005 Pulse (`.pulse/STATUS.md`) is updated when the project's stage or health changes, without any figure of the account (`docs/70-ops-monitoring.md`) | run 52664616454
- [ ] OPS-010 D1 is exported to R2 daily (`docs/70-ops-monitoring.md`)
- [ ] OPS-011 The recovery order is documented and drilled (`docs/70-ops-monitoring.md`)
- [x] OPS-012 A deploy can be rolled back to the previous version in one command, and migrations are written so the previous code... (`docs/70-ops-monitoring.md`) | run 52618288819
- [x] OPS-022 A monthly chore list (universe rebuild check, key age, dependency updates, central-bank dates for the Calendar) is... (`docs/70-ops-monitoring.md`) | run 52618288819
- [ ] OPS-030 Kill-switch drill, restore drill, provider-down drill (each provider in turn) and missed-run drill are scripted, an... (`docs/70-ops-monitoring.md`)
- [x] OPS-041 A weekly spend line (AI dollars, model calls, provider calls, Workflow steps without those of the Intelligence Engi... (`docs/60-capacity-and-budgets.md`) | run 52635213199
- [x] RSK-024 A kill-switch drill is part of the Phase 8 gate (`docs/33-risk-gate.md`) | run 52618288819
- [x] SCR-020 Every Saturday a report is written to R2, never to this public repository (ADR-013) (`docs/34-journal-and-scorecard.md`) | run 52616686667
- [ ] SEC-011 The Cloudflare token for deploys has the narrowest rights Cloudflare offers (`docs/85-security.md`)
- [ ] SEC-012 A key-rotation walk-through for every secret is in the runbook and was performed once in preview (`docs/85-security.md`)

## Phase 9: Paper launch

- [ ] EVL-001 The trial starts on a recorded date with the Alpaca paper account reset to a recorded starting cash (`docs/55-evaluation-protocol.md`)
- [ ] EVL-002 During the trial every order needs the Owner's approval (`docs/55-evaluation-protocol.md`)
- [x] EVL-003 A change to a rule, prompt, model, limit or data source during the trial is journalled and starts a new segment (`docs/55-evaluation-protocol.md`) | run 52653632083
- [x] EVL-004 The comparison with buy and hold charges Pentad's trades a cost of 5 basis points a side for shares and 25 for coin... (`docs/55-evaluation-protocol.md`) | run 52591434505
- [x] EVL-005 Grades are reviewed at 7, 14 and 30 days after each call in the weekly report, beside the 5-day final grade (`docs/55-evaluation-protocol.md`) | run 52635213199
- [x] EVL-010 `gates/phase-9.yaml` holds these thresholds and the weekly report prints each condition's state against them (`docs/55-evaluation-protocol.md`) | run 52591434505
- [ ] OPS-021 From the start of the paper trial, a change to rules, prompts, models or limits is labelled `trial-change`, needs t... (`docs/70-ops-monitoring.md`)

## Phase 10: Live gate

- [ ] BRK-041 Live mode needs live keys created by the Owner, `LIVE_UNLOCK`, and the two live caps (`docs/45-broker-spec.md`)
- [ ] BRK-051 The live-readiness report covers, from Alpaca's rules at that time, what applies to the Owner's live account type a... (`docs/45-broker-spec.md`)
- [ ] CMP-007 The live-readiness report reminds the Owner that taxes on gains, Alpaca's account terms for UK residents and the su... (`docs/90-compliance.md`)
- [ ] EVL-011 The live-readiness report lists each condition with its evidence, the incidents during the trial, the differences b... (`docs/55-evaluation-protocol.md`)
- [ ] EVL-020 Switching to live is one reviewed change that the build agent prepares and the Owner triggers (`docs/55-evaluation-protocol.md`)
- [ ] RSK-050 In live mode the same gate runs with the live account's numbers plus two more hard limits (`docs/33-risk-gate.md`)

## Phase 11: Thirty more screens

- [ ] APP-021 A screen shows names, figures, states and buttons (`docs/10-product-spec.md`)
- [ ] APP-022 The bar at the top (the menu button or the way back, the mode, the bell) stays in place on every screen while the r... (`docs/10-product-spec.md`)
- [ ] APP-023 "Sign out" stands at the end of the menu, apart from the screens and from "Go to “Stop all trading”", and asks once (`docs/10-product-spec.md`)
- [ ] APP-201 On Today what waits for a decision stands above everything that is new, and a run in progress shows how far it has... (`docs/10-product-spec.md`)
- [ ] APP-202 Menu has every other screen below its drawn rows, in the same groups and from the same list as the drawer (APP-016) (`docs/10-product-spec.md`)
- [ ] APP-203 Portfolio leads to cash, allocation, profit and loss and history, and says of what time its values are (`docs/10-product-spec.md`)
- [ ] APP-204 Position lists the fills it is made of and leads to the latest report (`docs/10-product-spec.md`)
- [ ] APP-205 A ranking made of closes carries the day of those closes, after a refresh too (`docs/10-product-spec.md`)
- [ ] APP-206 A change of the pinned names that could not be saved puts the last saved order back and says so (`docs/10-product-spec.md`)
- [ ] APP-207 Market news can be filtered by what is held and what is pinned (`docs/10-product-spec.md`)
- [ ] APP-208 Calendar shows when New York opens and closes that day (`docs/10-product-spec.md`)
- [ ] APP-209 Asset detail says when a price is from and when the research is from, separately (`docs/10-product-spec.md`)
- [ ] APP-210 Advanced chart names the source, the interval and a bar that is not finished (`docs/10-product-spec.md`)
- [ ] APP-211 Price alert leads to all alerts (`docs/10-product-spec.md`)
- [ ] APP-212 Notifications keeps a safety incident that is not over apart from messages that are only unread (`docs/10-product-spec.md`)
- [ ] APP-213 Agents leads to risk, account and costs (`docs/10-product-spec.md`)
- [ ] APP-214 Daily run counts what is done, missed and still to come, and an older run opens with the facts of its own day (`docs/10-product-spec.md`)
- [ ] APP-215 Proposals keeps waiting, blocked and replaced ideas apart and says what changed since the last call on that name (`docs/10-product-spec.md`)
- [ ] APP-216 Risk review shows the limit as it was at the decision, also after it has changed, and leads to the incident it belo... (`docs/10-product-spec.md`)
- [ ] APP-217 Review order that changes under the reader shows what it was before beside what it is now, and has to be reviewed a... (`docs/10-product-spec.md`)
- [ ] APP-218 Order status lists each fill, what is still open and the broker's time (`docs/10-product-spec.md`)
- [ ] APP-219 Order history can be filtered by rejected orders (`docs/10-product-spec.md`)
- [ ] APP-220 Scorecard leads from each figure to the calls and days behind it, for the same period (`docs/10-product-spec.md`)
- [ ] APP-222 Search finds screens, names, orders and decisions, in groups (`docs/10-product-spec.md`)
- [ ] APP-223 Manage shortcuts pins up to five screens to the top of the menu, in an order of the Owner's (`docs/10-product-spec.md`)
- [ ] APP-224 Cash ledger begins with the cash at the start and lists what changed it, each thing once (`docs/10-product-spec.md`)
- [ ] APP-225 Allocation shows weights by name, class and sector, all of one time, beside the limits that apply (`docs/10-product-spec.md`)
- [ ] APP-226 Profit and loss splits the change in value over a period into gains made, changes not realised, income, fees, money... (`docs/10-product-spec.md`)
- [ ] APP-227 Portfolio history shows value, cash and holdings as they were at a past close, with what happened that day (`docs/10-product-spec.md`)
- [ ] APP-228 Saved watchlists can be made, renamed and removed after a second question (`docs/10-product-spec.md`)
- [ ] APP-229 Market movers ranks a stated session by its closes and names the close it compares with, stocks and coins apart (`docs/10-product-spec.md`)
- [ ] APP-230 Trade ledger lists every fill by day with its order, quantity, price and time, and exports what is shown, through t... (`docs/10-product-spec.md`)
- [ ] APP-231 Closed positions lists the time from the first buy to zero with its fills, length and outcome (`docs/10-product-spec.md`)
- [ ] APP-232 Research centre lists every name a run was due to research, with its verdicts, what changed since the last run and... (`docs/10-product-spec.md`)
- [ ] APP-233 Agent report shows one name in one run as it was stored then (`docs/10-product-spec.md`)
- [ ] APP-234 Decision journal follows each call, no trade included, through the limits, the Owner's answer, the order and the grade (`docs/10-product-spec.md`)
- [ ] APP-235 Research schedule shows the next runs, days New York is closed, the last good run and what was missed, read only (`docs/10-product-spec.md`)
- [ ] APP-236 Earnings calendar shows past and coming reports, by date alone when the hour isn't confirmed (`docs/10-product-spec.md`)
- [ ] APP-237 Risk dashboard shows what is used of each limit, what stops buying at the moment, and the way to "Stop all trading" (`docs/10-product-spec.md`)
- [ ] APP-238 Position protection compares every holding with the stop-losses that are confirmed at the broker and with those the... (`docs/10-product-spec.md`)
- [ ] APP-239 Reconciliation shows the last comparison with the broker and every open difference (`docs/10-product-spec.md`)
- [ ] APP-240 Incident shows what set it off, what it touches, what Pentad did, and when it was seen and when it was over, as two... (`docs/10-product-spec.md`)
- [ ] APP-241 Alert centre lists all price alerts with threshold, state and when each last went off (`docs/10-product-spec.md`)
- [ ] APP-242 Notification preferences sets devices, quiet hours and the kinds that aren't about safety (`docs/10-product-spec.md`)
- [ ] APP-243 Performance breakdown compares names, sectors and the checks over one period, with the number of cases beside each (`docs/10-product-spec.md`)
- [ ] APP-244 Broker and account shows the mode, the broker's last answer as a state from a closed list with its time, and that l... (`docs/10-product-spec.md`)
- [ ] APP-245 Security shows of each passkey its name, when it was added, and when and for what it was last used, and whether the... (`docs/10-product-spec.md`)
- [ ] APP-246 Display and privacy holds what this device remembers (`docs/10-product-spec.md`)
- [ ] APP-247 System health shows prices, research, broker, comparison and notifications each by itself, with its last success (`docs/10-product-spec.md`)
- [ ] APP-248 AI usage and costs shows what Pentad has counted by day, agent and run beside the limit, and says that Anthropic's... (`docs/10-product-spec.md`)
- [ ] APP-249 Audit trail lists what the Owner did and what the system changed, read only, with filters, by the rule of APP-255 (`docs/10-product-spec.md`)
- [ ] APP-250 Help and glossary explains the signals, paper and live, the states of an order, why a price can be old and how to i... (`docs/10-product-spec.md`)
- [ ] APP-251 On real paper records the figures of money on screens 24, 25, 26, 27, 30, 31, 38, 39 and 43 agree to the cent with... (`docs/10-product-spec.md`)
- [ ] APP-252 A screen is loaded when it is opened (`docs/10-product-spec.md`)
- [ ] APP-253 Rows by day with a filter, a search, a next page and a link are one part of the app, used by every screen that is s... (`docs/10-product-spec.md`)
- [ ] APP-254 No screen from 21 to 53 acts (`docs/10-product-spec.md`)
- [ ] APP-255 In Activity, Incident and Audit trail each kind of record has a fixed sentence and a closed list of fields it may show (`docs/10-product-spec.md`)
- [ ] APP-256 Get started lists the set-up as it really stands (`docs/10-product-spec.md`)
- [ ] APP-257 While Pentad opens, its mark shows for 0.7 seconds from the start of the page and the app loads beneath it (`docs/10-product-spec.md`)
- [ ] APP-262 While trading or buying is stopped, a holding has no working stop-loss, or one of these is not known, every main sc... (`docs/10-product-spec.md`)
- [ ] APP-263 Under the value on Today, Portfolio and Position one line says how the last day went, in dollars and per cent, and... (`docs/10-product-spec.md`)
- [ ] APP-264 Below that line, on Portfolio alone, code names the one holding whose gain or loss in dollars was the largest in th... (`docs/10-product-spec.md`)
- [ ] APP-265 Each trade says in figures what it means (`docs/10-product-spec.md`)
- [ ] APP-266 On Proposals and Asset detail the reasons lead to what they rest on, and one line says what speaks against a buy or... (`docs/10-product-spec.md`)
- [ ] APP-268 Position has "Sell this holding" (ADR-031) (`docs/10-product-spec.md`)
- [ ] APP-286 Settings holds in one place what can be set and leads to what is set elsewhere (`docs/10-product-spec.md`)
- [ ] APP-287 Asset detail is the page to trade from (ADR-034) (`docs/10-product-spec.md`)
- [ ] APP-288 A row of the watchlist on Today says how far the price has moved since the last close, with a sign and in words a s... (`docs/10-product-spec.md`)
- [ ] APP-289 Risk limits changes the maximum position, the daily loss limit and the AI budget within ends that are code, by the... (`docs/10-product-spec.md`)
- [ ] APP-290 Buy or sell is drawn on the sample only (`docs/10-product-spec.md`)
- [ ] APP-291 Learn holds five paths of four short lessons, one for each blade of the mark, and offers the next lesson that isn't... (`docs/10-product-spec.md`)
- [ ] APP-292 A lesson is five or six cards of one thought each, with a picture, something to try or a question (`docs/10-product-spec.md`)
- [ ] APP-293 Learn offers one lesson that isn't done in a small notice, a day after the first look and then after 3, 7 and 14 da... (`docs/10-product-spec.md`)
- [ ] APP-294 News is a place of the bottom bar, between Proposals and Scorecard (`docs/10-product-spec.md`)
- [ ] APP-295 No letter of the app is drawn heavier than 600 (`docs/10-product-spec.md`)
- [ ] APP-303 The lines on the screens are of the day and move (`docs/10-product-spec.md`)
- [ ] APP-304 Discover's groups are US, Global (companies of other countries, listed in the US) and Crypto (`docs/10-product-spec.md`)
- [ ] APP-305 Market news is an edition, not one list (ADR-040) (`docs/10-product-spec.md`)
- [ ] APP-306 Under the balance Today has three lists, one at a time (`docs/10-product-spec.md`)
- [ ] APP-307 All stocks is the whole list that Pentad looks at, coins included, each with its name, its line, its price and its... (`docs/10-product-spec.md`)
- [ ] APP-308 Until Pentad has a value of its own, Today shows what the Owner's paper account at Alpaca holds, with the day and t... (`docs/10-product-spec.md`)
- [ ] APP-310 Drawing a page down from its top asks everything on it anew and leaves what stands there until the new figures are... (`docs/10-product-spec.md`)
- [ ] APP-311 While Today, Discover, a stock's page or its chart is open, the prices on it come by themselves (ADR-046) (`docs/10-product-spec.md`)
- [ ] BRK-016 The Owner's own sale (ADR-031) is an exit like any other (`docs/45-broker-spec.md`)
- [ ] CMP-015 An outlet's feed is read only when the Owner has said that it may be (`docs/90-compliance.md`)
- [ ] DAT-061 Bars within the day are for the screens alone (`src/routes/lines.ts`) (`docs/40-data-spec.md`)
- [ ] DAT-062 Between two evenings Market news fetches headlines itself, when somebody opens it (`docs/40-data-spec.md`)
- [ ] DAT-063 What a screen shows between two evenings (DAT-061, DAT-062) is stored in one file in R2 for each question, under a... (`docs/40-data-spec.md`)
- [ ] DAT-064 Prices that come by themselves (ADR-046) go through the Worker (`docs/40-data-spec.md`)
- [ ] RSK-005 A sale that the Owner starts (ADR-031) passes the same five checks and the same pre-checks as a proposed one, at th... (`docs/33-risk-gate.md`)

## Phase 13: The Intelligence Engine

- [ ] APP-296 A chart of these screens has one axis (`docs/10-product-spec.md`)
- [ ] APP-297 The mood of the crypto market is shown as one figure for all coins together, with its maker named right under it, a... (`docs/10-product-spec.md`)
- [ ] APP-298 Risks and opportunities open to their triggers, what speaks against them, their evidence and what ends them (`docs/10-product-spec.md`)
- [ ] APP-299 Sources says of each source how it stands, what may be stored and sent to the AI, and its credit, and shows how wel... (`docs/10-product-spec.md`)
- [ ] APP-300 Settings opens the alerts of Intelligence in place (`docs/10-product-spec.md`)
- [ ] APP-301 Intelligence begins with how the engine itself stands (off, no source that answers, or how many of its own sources... (`docs/10-product-spec.md`)
- [ ] APP-302 A name's intelligence has its overall reading with direction, evidence, age and time (`docs/10-product-spec.md`)
- [ ] INT-001 Each job has an id made of its name and its slot (`docs/36-intelligence.md`)
- [ ] INT-002 A source that fails is tried again with growing gaps, writes its failure in `intel_fetches`, and stops no other job (`docs/36-intelligence.md`)
- [ ] INT-003 Everything read from outside is data (`docs/36-intelligence.md`)
- [ ] INT-004 Nothing the engine does changes a row, a call, a proposal or an order of the daily run, and a test holds the list o... (`docs/36-intelligence.md`)
- [ ] INT-010 An item whose source isn't `ai (`docs/36-intelligence.md`)
- [ ] INT-011 No headline from a GDELT file is stored, logged, shown or sent (`docs/36-intelligence.md`)
- [ ] INT-012 The credit a source asks for stands where its figures are shown (`docs/36-intelligence.md`)
- [ ] INT-020 A match has a confidence from 0 to 100 and says what it rests on (`docs/36-intelligence.md`)
- [ ] INT-021 On a sample marked twice, by readers who don't know the rules or what they gave, at least 95% of the matches that c... (`docs/36-intelligence.md`)
- [ ] INT-022 Copies of a story on many sites are one story (`docs/36-intelligence.md`)
- [ ] INT-023 A story older than 72 hours when it comes in, or dated in the future, counts for nothing (`docs/36-intelligence.md`)
- [ ] INT-030 Every reading can be worked out again from the stored rows it names, as of its time, and a replay that reads later... (`docs/36-intelligence.md`)
- [ ] INT-031 A reading without enough evidence says so (`docs/36-intelligence.md`)
- [ ] INT-032 The move of a price is no part of `overall`, and what Fundamentals already counts isn't either (`docs/36-intelligence.md`)
- [ ] INT-033 A risk or an opportunity names its triggers, what speaks against it and what would end it, and is closed with a reason (`docs/36-intelligence.md`)
- [ ] INT-040 A statement without items, or with a figure, a ticker, a name, a day or a banned word that its items don't have, is... (`docs/36-intelligence.md`)
- [ ] INT-041 A name is asked about again only when its evidence changed (`docs/36-intelligence.md`)
- [ ] INT-042 The engine's calls stop at `INTEL_AI_DAILY_USD`, and what the evening run needs is kept free under `AI_DAILY_BUDGET... (`docs/36-intelligence.md`)
- [ ] INT-050 Both begin on the same day with the same cash, take the same names, prices, costs and limits, pass the same risk ga... (`docs/36-intelligence.md`)
- [ ] INT-051 The app shows both with the same measures (return after costs, deepest fall, swings, share of winners) and says fro... (`docs/36-intelligence.md`)
- [ ] INT-060 Every figure on these screens comes from a stored row, with its time (`docs/36-intelligence.md`)
- [ ] INT-061 An alert says what happened, to which name, why it matters, when, and from where (`docs/36-intelligence.md`)
- [ ] INT-062 A name's page counts Alpaca's articles that name it (`docs/36-intelligence.md`)
- [ ] INT-063 An alert that news is behind is told only when at least three different owners of sites we know point its way in th... (`docs/36-intelligence.md`)
- [ ] INT-064 While alerts are off, each hour writes down what it would tell of every name and tells nobody (`docs/36-intelligence.md`)
- [ ] INT-071 Each official body is read at its own address, as a job of its own, in its own hour, after everything else of the turn (`docs/36-intelligence.md`)
- [ ] INT-084 Market news shows what official bodies published in the last seven days by itself (`docs/36-intelligence.md`)
- [ ] INT-085 A title that may point at a person isn't shown, and in doubt none is (`docs/36-intelligence.md`)
