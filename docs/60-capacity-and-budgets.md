# Capacity and budgets

The Owner's worry is compute and surprise bills. This page is the sum that shows Pentad fits, and the tripwires that
say so early if it stops fitting. Estimates are marked as estimates; the caps are what protect the Owner.

## 1. Compute: none of the Owner's

| Work | Where it runs | Owner's machines |
| --- | --- | --- |
| The agents' thinking | Anthropic's servers | none |
| The daily run, the API, the crons | Cloudflare Workers and Workflows | none |
| Storage | Cloudflare D1 and R2 | none |
| Orders | Alpaca | none |
| Tests and deploys | GitHub-hosted runners | none |
| The build itself | Claude Code cloud sessions | none |

No Oracle VM, no Docker, no self-hosted runner, no local database stack. Nothing to keep alive.

## 2. One daily run, in numbers (estimates for 150 names)

| Step | Outbound calls | Notes |
| --- | --- | --- |
| Prices | about 6 | multi-symbol pages for shares and coins |
| News | about 10 to 40 | batches of symbols, pages, backup calls |
| Filings | about 130 small files + about 14 per company that filed | under 8 a second |
| Events and reference | about 30 | calendar once; sweeps spread over the week |
| Research | about 131 model calls at most while news isn't used (ADR-023), about 300 with it; far fewer on quiet days (carry-forward) | 4 in flight |
| Manager | 1 model call | |
| Total | about 500 to 600 | about 60 Workflow steps, minutes of wall-clock, seconds of CPU |

The outbound calls of the data steps, counted by `services/worker/test/evening-size.test.ts` on made-up answers for 130 shares
and 20 coins, each call taking 0.3 s. A step waits for its calls one after the other. The minutes include the 5 the run waits
for the closing prices, and leave out our own computing, the research and the manager.

| Evening | Alpaca | Finnhub | SEC | CoinGecko | Minutes | Workflow steps |
| --- | --- | --- | --- | --- | --- | --- |
| The very first: all histories, all company facts | 33 | 77 | 1,561 | 1 | 14 | 174 |
| Ordinary: 3 companies report, 40 names without news at Alpaca | 19 | 77 | 163 | 1 | 6 | 33 |
| Busy: 40 companies report, no news at Alpaca for anyone | 11 | 167 | 570 | 1 | 10 | 74 |
| Allowed a day (`config/providers.json`) | 5,000 | 5,000 | 5,000 | 300 | | |
| Most in one minute, of those allowed | 30 of 150 | 50 of 50 | 195 of 400 | 1 of 25 | | |

Finnhub is the one that sets the pace: on a busy evening it is asked as often as its minute allows. SEC's figure is the
kindest case, 11 calls for a company's facts; one that uses other tags can take up to 28, so the very first evening can take
about 3,800 calls and a good while longer.

### The first evening at full size

Played on 29 December 2026 with 150 names, 500 sessions and 700 days of bars, a twelfth story for every name, SEC files of 1,000 filings, a second
for every answer of the first evening, and the fake model. Research, the practice proposals and the seal are in it. It is no measurement of the real providers.

| | First evening | First evening, SEC's worst case | A busy second evening | Limit | |
| --- | --- | --- | --- | --- | --- |
| Requests of one run, D1 and R2 included | 9,543 | 11,990 | 5,893 | 10,000 by default | **raised to 50,000** in `wrangler.jsonc`: the run would have ended before its end |
| Calls to SEC in a day | 1,690 | 3,771 | 609 | 5,000, our own | **within a third** in the worst case; the three builds of the list that the app allows in a day add 861, and never more than 1,000 |
| Calls to SEC in a minute | 60 | 60 | 195 | 400, our own | |
| Calls to Alpaca in a day, in a minute | 59, 56 | the same | 43, 40 | 5,000 and 150, our own | |
| Minutes, without the model's own time | 35 | 69 | 8 | 60 before the Owner is told that it is late | **over it** in the worst case: "It had not finished by 22:15 UK." The run goes on and ends |
| Steps | 194 | 194 | 89 | 10,000 | |
| Calls to Claude, tokens in | 301, 0.7 million | | 301, 0.85 million | $6.00 a day | about $0.11 at the fake model's token count |
| D1 after it | 24 MB | | 26 MB | 10 GB | most of it is the history, which comes once |
| Largest answer of one query | 2.7 MB | | 2.8 MB | 50 MB | |
| Largest value written in one statement | 0.4 MB | | 0.4 MB | 2 MB | the news of one evening, 500 rows at a time |
| Largest result of a step | 7 KB | | 7 KB | 1 MiB | |
| Longest step, our own computing with the database | 1 s | | 1 s | 30 s | the sheets |
| Rows read and written in D1 | 1.3 and 0.24 million | | 0.9 and 0.02 million | 25,000 and 50 million a month are included | |

The other long jobs, against the same limit:

| Job | Requests | How it grows |
| --- | --- | --- |
| Build of the list, 320 names in the pool | about 900, of them 291 to the providers | with the pool |
| Replay over the whole history | 15 | hardly |
| Nightly export | about 260 | by one for each 500 or so rows |
| Weekly look at the export | 4 | one for each evening it looks at, ten at most |
| Nightly look at the whole journal | about 50 after the first evening, 13 more with each | about 4,800 after a year: half of the usual limit, a tenth of ours |

**What the limit counts.** Cloudflare's Workflows page says "Maximum number of subrequests per Workflow instance", 10,000, "configurable up to 10 million" on the paid plan by
`limits.subrequests`; its Wrangler page says "The maximum number of subrequests allowed per invocation". Neither says whether the count begins again when a
run wakes up. We take the stricter reading, one count for the whole run, and 50,000 is enough for that. Both pages count calls to D1 and R2 (all read on 29 December 2026).

**The evening run comes first.** Builds of the list may use the first 1,000 of SEC's 5,000 calls a day, whoever made those, and 4,000 stay for the evening, which needs 3,771 at worst. The app refuses a build with a sentence before it begins when it would not fit whole; one that is running, the month's own too, stops at the thousandth call. After a first evening no list can be built until the next day. The Intelligence Engine's calls count among the first 1,000 as well: it stops at 700 before the evening, so one build still fits, and often not three.

**A page that is left open** (APP-018) asks Alpaca for shares once a minute from New York's opening to its close and once after it, 391 times a day, and for coins every five
minutes, 288 times: 679 at most for a page that shows both. The look at the balance (ADR-041) is at most 200 calls a day, and ends the day Pentad has a value of its own. What the app reads by itself asks no more often than that, however many pages are open at one Worker.

**Prices that come by themselves** (ADR-046) take one call for each connection that is opened, and none for what comes through it: one connection for shares and one for coins while such a page is open, of the one each that an account may have. The Worker is charged for the request that opens it and for its CPU, a few milliseconds a minute (estimate), not for the time it stays open. A page opens a new one every 15 minutes: 32 for each of the two in a day of eight hours, 64 together. At most 300 are opened in a UTC day, whatever goes wrong.

A screen may ask only while the day's use, by whomever, is below **1,500 + 3,500 x the part of the UTC day that is over**, and never above 4,800,
and while a third of the minute's 150 is unused. So whatever the screens do, 3,500 x the rest of the day stays for the others. The sum for a day with
shares and coins held and alerts on both, played minute by minute in `services/worker/test/quotes.test.ts`:

| Who | Calls in a day |
| --- | --- |
| Stops and their checks: coins every minute, shares while New York trades, and the calendar once | 1,851 |
| Price alerts: coins every five minutes, shares while New York trades | 366 |
| The evening run | 60 |
| One page left open all day | 678 |
| The lines of the day (DAT-061): shares at the end of each 10 minutes of the session, coins of each half hour | 87 |
| Market news in use all day: headlines every fifteen minutes, outside the evening run's hours (DAT-062) | 96 at most |
| Together | 3,138 of 5,000 |

Market news asks by the same rule as a screen, and never more than 150 times a day, a number of its own. What it asks the outlets is counted apart (`feeds` in `config/intelligence.json`: 60 a minute, 2,000 a day):
an outlet asked every ten minutes all day is 144 calls. None of it costs anything, and no model reads it.

In the worst case, pages that open without end from midnight, the first three still get every call. When a screen may not ask, it shows the last price with
its time and says "No newer prices for now".

**The bars within the day** (DAT-061) are asked for while somebody looks, and then 87 times a day at most for the lists. Each chart of a day or a week
that is opened asks for its own name on top, again after five minutes at the earliest. All of it stops at 1,000 calls a day, 600 for shares and 400
for coins (`lines` in `config/intelligence.json`), and keeps to the rule above for every screen. It also asks nothing between 20:45 and 23:00 UK or while
a run has no end. The answers are held in one file for each question, which every copy of the Worker reads. An answer with the
session of 130 shares in 10 minutes is at most 5,070 bars of the 10,000 that one page holds.

**The stops' looks at prices** (DAT-014): with shares and coins held, about 395 calls a day for the shares, 1,440 for the coins and 17 for the
daily loss in the comparisons outside New York's hours, some 1,850 together. A share's price says nothing about its stop while New York is
closed, so the round doesn't ask for it then. The orders, the stops and the lists of splits are looked at every minute as before.

**When SEC's day is used up** the budgeter makes no further call and writes the drop down as `allowance`. A build then fails whole: no half list, nothing waits, the list in force
stays. An evening ends as degraded; a company whose figures did not all come keeps none of the new ones, and the next evening asks for them again. One file that fails in the same way on three evenings running is left out then, by name, and the company's other figures are kept.

### The Intelligence Engine, beside it

Measured on 300 real files of GDELT, 31 December 2026, in Cloudflare's own runtime on the build machine (`workerd`), with the real rules for the names. CPU is that machine's, not Cloudflare's.

| | Measured | Limit |
| --- | --- | --- |
| The largest file: 8.1 MB zipped, 25.4 MB open | 0.35 s CPU | 30 s a step |
| Memory of the whole process, idle, with that file, after 24 files in a row | 59 MB, 118 MB, 173 MB at most. That is more than the part Cloudflare counts, which can't be read here | 128 MB for the Worker's own part |
| Rows of a file, and those about a name of ours | about 990, about 40 | |
| D1 for a day of 96 files | about 3.3 MB, 8,000 rows | the hourly readings add about 7.5 MB and 10,000 rows, measured on 150 invented names |
| R2 for a day | about 1 MB, without the filings | |

| Calls in a day | At most (`config/intelligence.json`) | Ordinary (estimate) |
| --- | --- | --- |
| GDELT | 3,500 | 96; on the first day up to 3,000 for the 30 days before |
| SEC | 600, inside the 5,000 that all share | 130 lists in the afternoon, up to 324 through the day, and one for each new filing |
| BLS | 20, of the 25 it allows without a key and the 500 with the free one | 3 |
| Fear and Greed, Treasury, Fed, BEA | 40 each | 3 each |
| What offices publish, 11 feeds of 9 offices (ADR-045) | 700, and 40 a minute | about 230, 8 of them to the SEC and counted there. It costs nothing, and no model reads it; about 50 rows a day (estimate) |

The 30 days before are 2,880 files, four a step: 720 steps and the waits, fewer than 800 in the test, of the 10,000 an instance may have, and about 23,000 requests (estimate) of the 50,000. At a file every two or three seconds that is
two to three hours, and 2 h 15 min more if an evening falls into it.

The memory of a step can't be measured here. What a step holds at once is at most a few MB of text (the largest file is SEC's list of
companies, 1 MB; the largest answer 2.8 MB), against 128 MB. `services/worker/test/evening-size.test.ts` counts the requests at every change.

### The newsroom, beside it (off, ADR-042)

| | Estimate | Limit |
| --- | --- | --- |
| Claude, a day of 12 articles | $0.36; if each were written twice, about eight fit; one is begun only with $0.24 free, for ten calls at their dearest; no trial has measured it yet | `NEWSROOM_DAILY_USD` = $0.75, inside the engine's $2.00 |
| Rows a day | two or three for each article | |
| A trial, by hand | $0.25 to $0.45, and $0.03 more with its second set | $0.50 a run |

## 3. Money

| Item | Estimate | Hard stop |
| --- | --- | --- |
| Cloudflare Workers Paid | already paid, $5 a month; this workload sits inside the included amounts | an account spending alert at $10; any add-on is reported first |
| Cloudflare Workflows, billed since 10 August 2026 ([pricing](https://developers.cloudflare.com/workflows/reference/pricing/)) | $0: at most about 6,000 steps a month for the evening run and about 12,000 for the Intelligence Engine (estimate), of the 500,000 included, a sleep counted and a retry not. The state of an instance is kept 7 days after it ends, Cloudflare's own default, and counts until then; 1 GB is included | beyond that $0.80 for 100,000 steps and $0.20 a GB each month |
| Claude API | about $0.20 a run day, about $6 a month | `AI_DAILY_BUDGET_USD` = $6.00, at most $186 in a month of 31 days: the run stops calling the model at the cap. With the test runs, which have limits of their own, it stays under the $200 a month the Owner allows for Claude, which Pentad's own stop keeps; the limit at Anthropic is the outer net |
| The Intelligence Engine's part of it (docs/36, estimated on invented sheets with 3 characters a token and one answer in seven asked for twice; not yet measured) | a name $0.001, with a full sheet $0.002; the market brief and portfolio B's manager about $0.05 each a day. The first full day about $0.90 (up to 550 calls), an ordinary day about $0.40 (150 to 300), a wild day about $1.30 (550 with full sheets) | `INTEL_AI_DAILY_USD` = $2.00, inside the day's $6.00 and at most $62 a month of it; 25 names an hour |
| Anthropic key | | a monthly limit at Anthropic, set by the Owner: the outer net, higher than Pentad's own cap |
| Data providers | $0 | paid plans are proposals, never automatic |
| X posts | $0, off | Owner's approval; then `X_DAILY_BUDGET_USD` |
| GitHub Actions | inside the free minutes | suite under 5 minutes; alert at 70% of the month's minutes |

- **OPS-040** · P3 · The AI budgeter reads prices from `config/ai-prices.json`, meters every call from the API's own usage figures, and a test proves the call that would cross the cap is not made.
- **OPS-041** · P8 · A weekly spend line (AI dollars, model calls, provider calls, Workflow steps without those of the Intelligence Engine, D1 size) is part of the weekly report and of `/api/health`.
- **OPS-042** · P0 · CI fails if the whole test run takes longer than 5 minutes on a GitHub-hosted runner.

## 4. Storage growth (estimate)

| Store | Per year | Limit | Headroom |
| --- | --- | --- | --- |
| D1 | under 300 MB, and about 4 GB for the Intelligence Engine, two thirds of it its hourly readings | 10 GB a database | a little over two years at this rate; the attention line at 2 GB comes after about five months, and by then the older readings need a place in R2 |
| R2 raw payloads and sheets | about 2 to 4 GB | pay as you go, pennies at this size | reported weekly |

## 5. Triggers: when to tell the Owner

| Trigger | What it means | What the agent does |
| --- | --- | --- |
| AI spend at the cap, or above $1.00 (`AI_DAILY_TELL_USD`), 3 run days in a row | sheets too long, or carry-forward not working | report with the token breakdown; propose a fix; do not raise the cap |
| A provider allowance hit in a normal run | the batching is wrong or the plan changed | degrade, report, fix the batching |
| Free data feed proven to block a gate | for example, daily bars late every day | report under "Needs approval" with the paid plan's price |
| D1 over 2 GB | something is being stored that should be in R2 | report and fix |
| The trial reaches 60 days | the Scorecard counts every final grade of the segment each time it is opened: about 80,000 rows read after 30 days, of the 5 million a day that are free | measure it again; keep a tally for each day if it matters |
| Actions minutes over 70% | tests grew | trim or split the suite; never move to a self-hosted runner |
| Run time over 20 minutes | research batches too slow | report; consider batch mode |

## 6. Performance budgets for the app

- First load: at most 170 KB of JavaScript (gzip), fonts subset to Latin, no layout shift after first paint.
- Today is readable from cache with no network.
- Every API read answers in under 300 ms at the edge for the sizes above (a contract test with the fixture measures it).
