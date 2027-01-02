# Data spec

Where every piece of data comes from, how often, how it is stored, and what happens when a source is slow, wrong or
gone. The Owner's question, answered first.

## 1. Where the agents get their data

| What | Source | Used by |
| --- | --- | --- |
| Daily prices, latest prices | Alpaca market data | Technicals, sizing, alerts, charts, scorecard |
| Which names can be traded, market hours and holidays | Alpaca | universe, run calendar, orders |
| News, with pictures | 1. Alpaca News (each item names its feed; which count: ADR-023) | Sentiment, Market news screen |
| | 2. Finnhub company news (backup when Alpaca has none for a name) | same |
| | 3. SEC filings (official announcements) | Fundamentals, Market news screen |
| Company financial facts | SEC EDGAR structured data | Fundamentals |
| Earnings dates, earnings surprises, analyst recommendation counts, market value, sector | Finnhub | Fundamentals, Calendar, universe |
| Economic release dates | FRED, plus `config/economic-events.json` for central-bank meetings | Calendar |
| Coin market value, supply, longer-term change | CoinGecko | universe, Fundamentals for coins |
| Posts | X API, **off** (ADR-008) | Sentiment, only if the Owner turns it on |

The Owner's decision (29 Dec 2026): news uses exactly the three sources numbered above. That holds for the evening run and the agents. The Owner's wish of 1 January 2027,
"Make it the top outlets news page", adds the outlets' own public feeds for the Market news screen alone (DAT-062, ADR-040).

The Intelligence Engine has sources of its own (GDELT, SEC's filings, the Federal Reserve, the Treasury, the BLS, the BEA and Alternative.me). No agent of the evening run reads them. They, their hours and
their limits are in `docs/36-intelligence.md`; the rules below hold for them too. So do the feeds of official bodies for Market news and the newsroom (`config/official-sources.json`, ADR-045, `docs/37-newsroom.md`): no agent of the daily run gets them.

## 2. Rules for all providers

- **DAT-001** · P1 · Every provider sits behind an adapter with one interface per need (prices, news, facts, events); the engine never calls a provider directly, and each adapter has a recorded-payload fake for tests.
- **DAT-002** · P1 · Every successful (2xx) response body is stored unchanged in R2 (`raw/<provider>/<yyyy>/<mm>/<dd>/<key>.json.gz`) with a `raw_fetches` row (provider, endpoint, parameter hash, status, bytes, `fetched_at`); parsed rows point back to it. Any other answer gets its row only, because an error page can repeat the address it was asked at and FRED's address holds the key. Two answers of the Intelligence Engine have a row and no file of their own: GDELT's file, of which the rows about our names are kept, and a filing at the SEC, of which the text is. Neither have the bars within the day (DAT-061), of which nothing is kept.
- **DAT-003** · P1 · Parsed rows are append-only with `fetched_at`; a later correction from a provider is a new row, and readers take the newest row at or before their `as_of`. A filing is its accession number: SEC corrects with a new filing (10-K/A), so another text under the same number is counted in the run's row and not stored again.
- **DAT-004** · P1 · The budgeter holds each provider's per-minute and per-day allowance (section 9), spaces calls, backs off on 429 and 5xx with jitter, and records every call it drops in `job_runs`. When SEC's day runs short, building the list of names gives way to the evening run, never the other way round: a build stops at `list_per_day` (`config/providers.json`), and one asked for in the app is refused before it begins when it would not fit. Before the evening the Intelligence Engine stops once 700 of SEC's 5,000 calls were made that day by anybody: 4,300 are left, and an evening at its worst (3,771) and a build (287) fit into them together. While a list is being built it asks SEC nothing (`docs/36-intelligence.md`).
A provider named in `switched_off` in `config/providers.json` is not asked at all, by choice (ADR-019). DAT-021, DAT-040, DAT-041 and
DAT-043 wait for as long as theirs is there. An evening without it is complete when nothing else is missing.

- **DAT-005** · P1 · When a provider is down, the run continues with what it has: names without a fresh price are `stale` and cannot be bought; names without fresh news or facts carry forward; the Daily run screen lists what was missing.
- **DAT-006** · P1 · Provider keys are Worker secrets; a key is never logged, never stored in D1 or R2, and never sent to the app. Nothing but a GET ever leaves for a data provider, and the one place that sends holds it: Alpaca's paper key gives prices and could place orders too.
- **DAT-007** · P1 · Every parsed value is validated (type, range, unit, date) before storage; a row that fails is kept in R2 only and counted.

## 3. Alpaca market data

- **DAT-010** · P1 · Daily bars for all stock members are fetched with the multi-symbol bars endpoint, adjusted for splits and dividends, in pages; a first backfill loads 500 trading days, so the 200-day average and its weekly trend exist from day one and the replay has its 250 sessions after the 220 closes a Pass or Fail needs.
- **DAT-011** · P1 · The price step asks for the consolidated feed with an end time 16 minutes in the past, and not before 20 minutes after the close, because asked earlier today's bar can come without its closing price; if today's bar is missing or the plan refuses, it retries for up to 20 minutes, then falls back to the single-exchange feed and marks `price_source`. When every name still missing had no bar the session before either, by a whole answer of the same evening, the second try is the last: a halted share does not hold up every evening.
- **DAT-012** · P1 · Coin bars come from the crypto bars endpoint by UTC day; a first backfill loads 700 days, because a coin's Pass or Fail needs 228 closes and the replay's 250 US sessions span more than a year.
- **DAT-013** · P1 · On a split, dividend or symbol change (corporate actions endpoint), the name's whole history is refetched and stored as new rows; the endpoint goes by process date, so the run asks for a wide window and acts on the ex-date. It asks before it stores the day's prices. A history that still shows a split's jump is not stored: the name has no price that evening and the next one tries again. The same goes for a share whose close moved by more than a quarter in one day with no listed reason (the smallest splits, 5-for-4 and 4-for-3, can't be told from a bad day); the Owner is told that evening, and the evening after that day is stored as it was. While the move still stands in the stored prices, a sale proposed for the name says so in its reason. The listed splits are stored as they are heard, one that is taken off the list included (`listed_splits`); a stock dividend is one of them, with the shares held after as its rate (1.05 for 5%). Cash dividends with their amount and currency, spin-offs and mergers are kept in the same way (`listed_events`).
- **DAT-014** · P5 · Latest prices for the app, alerts and the software stop come from the multi-symbol snapshot endpoint, one call per poll, cached for 60 seconds. The minute's round over the stops asks for a share's price while New York trades and in the five minutes before, by the broker's own clock, and always when that clock can't be read; for a coin's at any time.
- **DAT-061** · P11 · Bars within the day are for the screens alone (`src/routes/lines.ts`): no rule, agent or order reads them, and no evening asks for them. For the small lines one question brings all shares (10 minutes a bar) and one all coins (30 minutes); a chart asks for its own name when it is opened (5 or 15 minutes for a day, 30 minutes or two hours for a week). Shares come from the full feed of all exchanges, which the free plan gives from 15 minutes back on, so we ask up to 16 minutes ago. The live feed is of one exchange (IEX) with too few trades for a line: only the newest price comes from it. Shares have the regular session, 09:30 to 16:00 in New York and to 13:00 on a short day (`config/market-days.json`). An answer is shared for five minutes through a file of its own (`lines/`, DAT-063) and asked for again only when another step is over. Nothing of it goes into a table or the raw files: the call has its row in `raw_fetches`, under a name of its own, and its share of Alpaca's day (`lines` in `config/intelligence.json`). Nothing is asked between 20:45 and 23:00 UK, while a run has no end, or without room (`docs/60-capacity-and-budgets.md`). Then, and when Alpaca doesn't answer in five seconds, the last line stands and says up to when it goes, or there is none.
- **DAT-063** · P11 · What a screen shows between two evenings (DAT-061, DAT-062) is stored in one file in R2 for each question, under a fixed name, and the next answer takes its place. This is the one exception from append-only, because it is no record: no decision rests on it, the evening fetches and keeps its own, and no agent, rule, reading or order reads it. It holds no more than the screen shows, says how old it is, and is deleted once nobody has asked anew for a day. However many open a screen at once, one of them asks: the others get what was known before, or wait for that answer for five seconds at most. Cloudflare's own cache isn't used, because nothing says that it works behind Access.
- **DAT-064** · P11 · Prices that come by themselves (ADR-046) go through the Worker: `GET /api/live` is a WebSocket behind the sign-in, and only from Pentad's own page. The page names what it shows; only names on Pentad's list go on to Alpaca, at most 30 shares and 30 coins, one connection for each of the two kinds and none that isn't needed. Of Alpaca's messages only a trade's price and time are taken, each checked, no time from the future and none older than the last; what is new goes to the page once a second. No price is stored, and no agent, run, check, alert or order reads one. Each opening asks the budgeter for its turn and is counted like a call (DAT-002, DAT-004), shares and coins together at most 300 in a UTC day, and none between an evening run's start and its end. It ends from 20:45 UK until the evening's analysis has ended, with the sign-in, after 50 seconds without a word from the page, and after 15 minutes.
  A screen asks only within its share of Alpaca's day, which grows with the day, and while a third of its minute is unused (`docs/60-capacity-and-budgets.md`); otherwise, and when no price
  comes, it shows the last close with its day. Once the close of a day is stored, a trade after it is not shown. Discover shows closes only.
- **DAT-015** · P1 · The market calendar and clock decide session dates, the next open ("Next US session · 14:30 UK") and whether today is a trading day.

- **Own use only.** Alpaca's data is for the Owner and for the services that work for him (`docs/reports/provider-terms.md`,
  question 4). No price, no figure worked out from one and no news text of Alpaca's goes into this public repository: not into
  its code, fixtures, logs, artifacts, reports or pictures. Those use invented names and sample data. A model's answer can quote its sheet, so
  `agents-live.yml`, whose log and recording are public (of a red run neither is, `scripts/private_run.mjs`), asks about invented companies only. The Worker's own logs name
  what failed and never what was read (`services/worker/test/logs.test.ts`).

## 4. News

- **DAT-020** · P1 · Alpaca News is fetched since the last run for all members in batches of symbols; each version of an item is stored with id, headline, summary, author, source, time, symbols, URL and one image URL. A name that is new to the evening has its news of the last ten days read once, ten names at a time (ADR-023).
- **DAT-021** · P1 · For a member with no Alpaca item in 3 days, Finnhub company news is fetched for those days; items are de-duplicated by URL and by normalised headline.
- **DAT-022** · P1 · New SEC filings of types 8-K, 10-Q, 10-K, 6-K, 20-F and 40-F become news items with the form type as the kind and a link to the filing.
- **DAT-023** · P7 · Pictures are shown from the provider's image URL through the Worker's image proxy with a size cap and cache; an item without a picture uses the drawn placeholder; the source is credited on the item.
  The one host is `cdn.benzinga.com`, from Alpaca's documentation; a picture from elsewhere is not shown until its host is added to
  `providers/picture.ts`.
- **DAT-024** · P3 · One strict reader classifies headlines by a fixed list (`services/worker/src/agents/themes.ts`), analysts who raise or lower a price target, upgrade or downgrade among them, and counts them; Sentiment's sentence says how many news reports there are, and never that it is so. A headline that asks, denies, hopes or speaks of somebody else counts for nothing; the list has tests.
- **DAT-025** · P7 · Of a story's text only the headline and a summary of at most 300 characters are stored, with its link, source and picture address; full article text is never asked for, stored or displayed. The screen shows the headline, the source and the link; the summary is for the fact sheets.
- **DAT-062** · P11 · Between two evenings Market news fetches headlines itself, when somebody opens it: from the outlets that are switched on in `config/news-outlets.json` (the Owner said yes to eight on 1 Jan 2027: ADR-040 says which are on and what the others wait for), each outlet's own feed at most every ten minutes, and from Alpaca, one question about all names at most every fifteen and 150 times a day, apart from the outlets' switches. Nobody is asked from 20:45 to 23:00 UK, nor while an evening run has no end; then, and when one doesn't answer, its last copy is shown with its time, for a day. A copy is one file (`news/`, DAT-063). No headline goes into a table, and of each call `raw_fetches` has a row without the answer.
  A feed is untrusted. It is asked at one fixed https address, without a name, a cookie or where the question comes from, and no redirect is followed. At most 1 MB and 30 stories are read of it; a document with a DOCTYPE is refused, and
  no entity is resolved but XML's five and numbers. Of a story only the headline (200 characters, as plain text), the link and the time are taken: the link only to the outlet's own hosts, by https, and no time from the future. An outlet that refuses is left alone for an hour. One that refuses, sends something else or sends nothing isn't on the page, and Sources (73) says which and why.

## 5. Company facts (SEC EDGAR)

- **DAT-030** · P1 · Tickers map to SEC company ids through SEC's ticker file, refreshed monthly; every request carries the `User-Agent` header with `SEC_CONTACT_EMAIL` and stays under 8 requests a second.
- **DAT-031** · P1 · New filings are detected daily from each member's submissions file; a new annual or quarterly report triggers a fetch of that company's facts by concept (`companyconcept`), never the whole-company facts file. The new figures of a company are kept all or none, and asked for again the next evening; a single file that has failed in the same way on three evenings running is left out, and the evening's note names it.
- **DAT-032** · P1 · A concept map (`config/sec-concepts.json`) lists, for each fact on the sheet, the US GAAP tags to try in order and the IFRS tags for foreign filers; a fact with no matching tag is left off the sheet, never estimated.
- **DAT-033** · P1 · Derived figures (year-over-year change, margins) are computed by code from two stored facts with matching periods and units, and the sheet names both.
- **DAT-034** · P1 · Foreign filers report yearly (and sometimes half-yearly); the sheet states the period and filing date of every fact so an old figure is visibly old.
- **DAT-035** · P4 · An 8-K is stored with its item numbers as the SEC gives them, and never with its text; code gives them fixed words (`config/filing-items.json`). Each whole reading of a company's list is on record, so "nothing was found" and "it was not read" are told apart, and with it whether the company tells of events on Form 8-K or on 6-K, which has no numbers. One company's list can be read again before a buy, inside the list's part of the SEC's day (ADR-024).

## 6. Events and reference data

- **DAT-040** · P1 · Finnhub's earnings calendar is fetched daily for the next 30 days in one call and stored; earnings surprises are fetched for a member after it reports and in a weekly sweep; recommendation counts weekly.
- **DAT-041** · P1 · Finnhub's company profile supplies market value, sector and country for the monthly universe build.
- **DAT-042** · P7 · FRED release dates for the releases in `config/economic-events.json` are fetched weekly; each event takes its usual time from the config, by New York's clock, because for some weeks in March and in autumn the UK is an hour nearer to it; central-bank meeting dates come from the config alone. The Calendar carries the notice FRED's terms ask for when it shows a day FRED gave.
- **DAT-043** · P1 · CoinGecko's markets endpoint is fetched once a day for coin market value, supply and 7 and 30 day change; "Powered by CoinGecko API", with a link to CoinGecko, appears wherever those figures show, and where an agent wrote of a coin while it could have them. While CoinGecko is not asked, or its data may not go to the model, no such text has them and nothing is credited there.

## 7. X posts (off)

Kept as a specified, switched-off module so turning it on later is a decision, not a project (ADR-008).

- **DAT-050** · P3 · With `X_ENABLED=false` no X call is made, no X key is required, and no screen mentions X.
- **DAT-051** · P3 · Off by decision (ADR-008); proved only if it is ever switched on. If enabled, code picks up to 20 posts per priority name (pinned names and open positions): last 24 hours, the name's cashtag, English, originals only, at most three cashtags, near-duplicates dropped, ranked by likes plus reposts, at most two per account; spend is checked against `X_DAILY_BUDGET_USD` before every request.

## 8. Storage and retention

| Data | Where | Kept |
| --- | --- | --- |
| Raw payloads | R2 | kept; removal is an Owner decision |
| Bars, news items, facts, events | D1 | kept |
| Fact sheets | R2 (body), D1 (hash, key) | kept |
| Journal | D1, manifests in R2 | kept, immutable |
| D1 export | R2, daily | 35 daily, 12 monthly, by number and not by age |
| The engine's rows (`intel_*`) | D1 | kept |
| Of GDELT's files the rows about our names, and the text of filings | R2, `intel/` | kept |

- **DAT-060** · P8 · D1 is exported to R2 every day; a restore into a scratch database is tested in the Phase 8 gate.

## 9. Provider facts register

Checked means read on the provider's own pages on 29 Dec 2026. "Re-check" names the phase whose gate must confirm it
against the live service; if the live service disagrees, the live service wins and this table is corrected.

| Fact | Status | Re-check |
| --- | --- | --- |
| Alpaca paper trading is free and uses the same API as live with different keys and host | checked | P0 |
| Alpaca's free data plan: real-time from one exchange, 200 historical calls a minute, history from 2016, not the latest 15 minutes of the consolidated feed | checked | P1 |
| Alpaca News has history and a stream, at most 50 items a page, and items carry images in up to three sizes. Its pages say that `source` names the feed an item came from; their one example is "fiscal.ai", and they give no list (read again on 30 Dec 2026). Each item is credited to its own `source` | checked | P1 |
| Alpaca lists corporate actions by `process_date`, which for a dividend is about its payment day, and they can arrive late; the day a price moves is `ex_date` | checked | P1 |
| Alpaca refuses a whole question about latest prices for one symbol it does not know, and names it ("invalid symbol: …") | said by Alpaca's staff in its forum; for bars, news and corporate actions its pages say nothing. Pentad leaves that name out and asks once more, for all four | P1, with the first key |
| A renamed share: `name_changes` has both symbols; the old one's past prices come under the new one from the day after | checked on 30 December 2026. The Owner is told what the share is called now, when it has no price any more | P1 |
| Alpaca's `rate` of a stock dividend is the shares held after (1.05 for 5%); a story's `url` can be empty | checked on 30 December 2026. A story without a link is left out and counted | P1 |
| SEC's filing times (`acceptanceDateTime`) are UTC | not certain: others have found a part of them late by New York's distance from UTC, once or twice, and say that it changed in October 2026. A time up to 10 hours ahead counts from when the filing was seen | P1, on the first evening |
| An 8-K's item numbers are in `filings.recent.items`, as "4.02,9.01" | known from outside this project, not seen by the build. A company whose 8-Ks all come without a number counts as not known | P1, on the first evening |
| Alpaca's daily coin bars start at 00:00 UTC, need no key, and carry up to 16 decimals | checked against the live service | P1 |
| Coins in the candidate pool with no daily bars at Alpaca: XLM, HBAR, SUI, TRX; MKR's stop in September 2025. 29 of the 34 have current bars; ADA and seven others only since February 2026 | checked against the live service | P1 |
| Alpaca fractional orders: market, limit, stop and stop-limit with time in force Day; no fractional short sales | checked | P5 |
| Bracket orders with fractional quantities | not confirmed: design does not rely on it | P5 |
| Alpaca coins: market, limit and stop-limit orders; time in force gtc or ioc; fractional; 24 hours | checked | P5 |
| Alpaca trades foreign companies as ADRs, whole and fractional, in normal US hours only | checked | P1 |
| Alpaca's price feed for over-the-counter symbols | not confirmed: OTC is off | P1 |
| A Day order sent while the market is closed queues for the next session | assumed from the mockup and common practice | P5 |
| SEC EDGAR: free JSON, no key, at most 10 requests a second, a contact header is required | checked | P1 |
| Foreign filers tag annual reports with the IFRS taxonomy | checked | P1 |
| Finnhub free: about 60 calls a minute; company news, earnings calendar, surprises, recommendation trends, profile | checked | P1 |
| Finnhub company news covers North American companies only, a year back; there is also a limit of 30 calls a second on every plan | checked | P1 |
| Finnhub's market value is in the company's filing currency (`currency` in its profile) | not proven: its page does not say. The build converts to dollars on this reading and ranks no company whose currency is missing or has no rate | P1, with the first key |
| SEC's company record gives the business address (`addresses.business`, a US state's own two letters, or SEC's code with the country in words, or for many foreign companies the word in `country` alone) and the industry code (`sic`) | checked on 58 companies' real records on 29 Dec 2026; the whole pool only at the first build. A company whose address can't be read is left out, with the reason | P1 |
| Finnhub price targets and upgrade lists are paid | checked: design uses headlines instead | P1 |
| FRED: free key, release-date endpoints | checked | P7 |
| CoinGecko demo plan: 100 calls a minute | checked | P1 |
| CoinGecko demo plan: free, 10,000 calls a month, attribution required | read at planning; the pricing page refused the build session, so not yet confirmed again | P1 |
| X API: $0.005 per post read, bought as credits, no monthly plan | checked | only if turned on |
| Claude API: structured outputs by JSON schema; model ids and prices | checked; prices in `config/ai-prices.json` | P3 |
| Cloudflare Workers Paid: $5 a month; 30 s CPU by default; D1 10 GB a database; Workflows and Access included at this size | checked | P0 |
| Workers Paid: 10,000 outbound requests an invocation by default, 128 MB of memory. Workflows: 10,000 requests an instance and 10,000 steps by default, 30 s CPU a step, 1 MiB a step result | checked again on 29 December 2026: calls to D1 and R2 count as requests, a batch as one. So a step makes up to about 640 and a first evening 9,500 or more; the limit is set to 50,000 (`docs/60-capacity-and-budgets.md` section 2) | P0 |
| GitHub Actions: standard hosted runners are free for public repositories (ADR-013) | checked | P0 |
| Web Push on iPhone needs the app installed to the home screen | assumed | P7 |
