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
| Research | about 300 model calls at most; far fewer on quiet days (carry-forward) | 4 in flight |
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

## 3. Money

| Item | Estimate | Hard stop |
| --- | --- | --- |
| Cloudflare Workers Paid | already paid, $5 a month; this workload sits inside the included amounts | an account spending alert at $10; any add-on is reported first |
| Cloudflare Workflows, billed since 10 August 2026 ([pricing](https://developers.cloudflare.com/workflows/reference/pricing/)) | $0: at most about 6,000 steps a month of the 500,000 included, a sleep counted and a retry not. The state of an instance is kept 7 days after it ends, Cloudflare's own default, and counts until then; 1 GB is included | beyond that $0.80 for 100,000 steps and $0.20 a GB each month |
| Claude API | about $0.20 a run day, about $6 a month | `AI_DAILY_BUDGET_USD` = $1.00: the run stops calling the model at the cap |
| Anthropic key | | a monthly limit on the key itself, set by the Owner at day 0 (suggested $40) |
| Data providers | $0 | paid plans are proposals, never automatic |
| X posts | $0, off | Owner's approval; then `X_DAILY_BUDGET_USD` |
| GitHub Actions | inside the free minutes | suite under 5 minutes; alert at 70% of the month's minutes |

- **OPS-040** · P3 · The AI budgeter reads prices from `config/ai-prices.json`, meters every call from the API's own usage figures, and a test proves the call that would cross the cap is not made.
- **OPS-041** · P8 · A weekly spend line (AI dollars, model calls, provider calls, Workflow steps, D1 size, Actions minutes) is part of the weekly report and of `/api/health`.
- **OPS-042** · P0 · CI fails if the whole test run takes longer than 5 minutes on a GitHub-hosted runner.

## 4. Storage growth (estimate)

| Store | Per year | Limit | Headroom |
| --- | --- | --- | --- |
| D1 | under 300 MB | 10 GB a database | decades at this rate; attention line at 2 GB |
| R2 raw payloads and sheets | about 2 to 4 GB | pay as you go, pennies at this size | reported weekly |

## 5. Triggers: when to tell the Owner

| Trigger | What it means | What the agent does |
| --- | --- | --- |
| AI spend at the cap 3 run days in a row | sheets too long, or carry-forward not working | report with the token breakdown; propose a fix; do not raise the cap |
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
