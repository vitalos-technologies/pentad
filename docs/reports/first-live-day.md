# The first day of live data: a plan, not yet carried out

For the Owner and for the sessions that help. **Nothing here has been done, and none of it starts without the Owner's own word.** It is
about data only: the broker stays `fake`, the mode stays `paper`, and no order can leave (`docs/adr/020-practice-evenings.md`). The
commands and the reasons are in `docs/80-runbook.md`; this page has the order, the times and what good looks like.

**It happens in production, on `pentad.vitalos.co.uk`.** Preview cannot do it: it may not hold Alpaca's or Anthropic's keys (ADR-013),
so there it would collect nothing from either. That means there is no rehearsal on preview first. What stands in for one is the test
suite on made-up answers and the way back at the end of this page.

## What needs the Owner

| | What | When |
| --- | --- | --- |
| **YES** | "Turn live data on" | before step 1 |
| **HANDS** | two passkeys and the recovery code on paper | step 3, at once |
| **HANDS** | read the list of names, and say yes to it | step 5 |
| **HANDS** | a computer with this repository, and a one-day Cloudflare token made and later deleted by the Owner | steps 4 and 6 |
| **HANDS** | "Proposal alerts" on, on the phone | step 7 |

No money is spent beyond what is there: the data costs nothing, and the model stops at $1.00 a day (`docs/60-capacity-and-budgets.md`).

## Before the day

All of these, or the day waits:

- The red-team set is green live (`PROGRESS.md`, Phase 3). The first evening lets the agents read real news, and by the settings of
  that day it is also the first practice evening.
- `/api/health` of production is well and names no missing secret. It shows that `SEC_CONTACT_EMAIL` and the keys are there. It does
  not show that they work: the first call to each does.
- The Owner has the app on the phone, at `pentad.vitalos.co.uk`.
- At least one night's export is there, and `check` of the runbook's "Restore the database" says that it restores.
- Finnhub and CoinGecko may stay switched off (ADR-019). Then earnings dates, analysts' counts and coins' market values are missing, by
  choice, and the gate of Phase 1 stays red until the Owner has decided about them.
- Nothing else is merged that day.

**Which day:** a day on which the US market is open, begun by midday in the UK. On a weekend the evening has coins only. A Saturday also works
for the list alone: it is then built by itself at 06:30 UTC.

## One page to read first: SEC's own

SEC's site refuses the build session, so nobody here has read its terms (CMP-006). **The Owner**, or anybody with a browser, opens
<https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data> and finds the answers to three questions. A web search
led to that address; what it says of the page is in brackets and is not checked.

1. How many requests a second are allowed? [10.] Pentad stays under 7.
2. How does a program have to say who it is, and is a contact address enough? [A name and an address in the `User-Agent`.] Pentad sends both,
   the address from `SEC_CONTACT_EMAIL`.
3. Is there any rule on storing the data, or on giving it to a service that works on it, such as the Claude API? Pentad does both. If
   the page says nothing about it, that is an answer too; look whether it links to a page about reuse.

The answers go into SEC's row in `docs/reports/provider-terms.md`, with the day.

## The day, step by step

Times marked "about" are worked out from the number of calls and made-up answers. Nobody has measured them on the real providers.

| Step | Who | What | How long | Good when | Where it is seen |
| --- | --- | --- | --- | --- | --- |
| 1 | a session, **after the Owner's YES** | a pull request that sets `DATA_SOURCE` to `live` for `production`, and nothing else | the checks and the deploy, about 10 minutes | the deploy is green | GitHub, Actions |
| 2 | a session | look at `/api/health` | a minute | well, and `data_source` is `live` | the deploy's log |
| 3 | **the Owner**, at once | open the app, make two passkeys, write the recovery code on paper (runbook, "Going live with the data", step 4) | 5 minutes | both are listed | the app, Agents |
| | | Meanwhile the sample is gone | | "There is no real data here yet." on most screens. That is right | the app |
| 4 | **the Owner**, on a computer, with a session | build the list of names: runbook, "Let a list of names in", the command of its step 2, with a new `--id` | about 3 minutes, about 290 calls to SEC and 10 to Alpaca | the notice "The first list of names is ready to read" | Notifications |
| 5 | **the Owner** and the Planner | read it: how many names (150), who was left out and why | as long as it takes, within three days | nobody is missing who should be there | the same notice |
| 6 | **the Owner**, on a computer, **after a YES to the list** | let it in: the same section, its step 3 | a minute | its row in `job_runs` says "let in by hand". The app has no word for this one | in Watchlist the names can be found and pinned; they have no price yet |
| 7 | **the Owner** | pin the names to follow; Agents, "Proposal alerts" on, and say yes to the phone's question | 5 minutes | the phone is in the list of devices | Notifications, at the end |
| 8 | nobody | 21:15 UK: the first evening begins by itself | about 20 to 75 minutes, see below | "Run in progress" | Daily run |
| 9 | nobody | the evening ends | | "Research complete" on the phone, and a tap opens the run. "Daily run finished" with fewer than 150 is good too when the reasons are | the phone; Daily run |
| 10 | **the Owner** and a session | look round, by the list below | 15 minutes | | the app |
| 11 | nobody | 03:20 UTC: the export, and the look at the whole journal | minutes | no notice about either | Agents: no line "Not normal" |
| 12 | **the Owner** | delete the one-day token | a minute | it is gone | Cloudflare |

### Steps 4 and 6 without a computer

*Being looked into by the Platform seat: a workflow on GitHub that is started by hand, so that neither a computer nor a token of the Owner's
is needed. Until it is written here, both steps need them.*

### What the first evening fetches

| | Calls | Allowed a day | Note |
| --- | --- | --- | --- |
| Alpaca | about 40 | 5,000 | the history of 500 sessions for each share and 700 days for each coin, ten names at a time; the day's prices; news |
| SEC | about 1,600, at worst about 3,800 | 5,000 | each company's last reports and their figures, never more than 400 a minute. This sets the time |
| FRED | 4 | 500 | the days of four economic releases |
| Claude | at most about 300 | $1.00 | the last run on 150 invented names cost $0.16 |

On made-up answers that take 0.3 s each, collecting took 13 minutes, 5 of them spent waiting for the closing prices. With a second for each
answer it took 35, and 69 in SEC's worst case. The research took 2 minutes on invented names. An evening over 20 minutes says so in its
note, and at 22:15 UK the app says "Daily run incomplete: It had not finished by 22:15 UK." On the first evening neither is a fault: the run
goes on. The second evening is an ordinary one, about 10 minutes.

Two builds of the list and an evening at its worst stay inside SEC's day. A third build that day would not be wise.

### Looking round afterwards (step 10)

- **Daily run:** ended, with how many of 150 were reviewed and what was missing. Nothing about Finnhub or CoinGecko counts as missing.
- **Today:** the pinned names with a price and its day. The portfolio has no value yet, because no broker is connected.
- **A share and its chart:** about two years of closes. Compare one close with the exchange's or another site's by eye.
- **A coin**, for example Bitcoin: the same. It shows that the slash in its name gets through.
- **Market news:** headlines with their source, a link that opens the story, and pictures. No picture at all means that they come from
  another host than the documentation says; the names' marks stand there instead. Tell the build.
- **Calendar:** the Fed's decisions, the days from FRED, and FRED's notice at the foot.
- **Proposals:** empty. An evening without a broker is a practice evening: what it would have proposed is in its report in R2,
  `reports/practice/<date>.md`, and never on a screen.

None of what is seen goes into an issue, a commit or a picture for this repository: it is Alpaca's data and the Owner's (ADR-013).

## What can go wrong

| What is seen | Most likely | What to do |
| --- | --- | --- |
| Step 2: a problem is named | a setting or a secret | way back, then put it right |
| Step 4: "The list of names was not renewed", could not be finished | a provider did not answer, or SEC refuses us because of the contact address | the row of the build in `job_runs` names the step. Build once more, with another `--id`. Twice the same: way back or wait; nothing is lost |
| Step 4: refused, "SEC's record of … could not be read whole" or "… had no usual price" | more than 3% of the names are unknown | the same. The limit is not loosened for it |
| Step 5: a large company is missing | it is not in the pool, or its record could not be read | the reason stands beside it. Do not let the list in; the build looks into it |
| Step 6: "The list of names was not let in" | older than three days, or a name mistyped | read the notice, build again |
| Step 8: nothing at 21:25, "Daily run incomplete: It had not started by 21:25 UK." | the list is not in force, or the cron did not start it | look at the list first. The next evening tries again by itself |
| "It had not finished by 22:15 UK." | a slow first evening | wait for its end; the runbook only when it still runs at midnight |
| Step 9: "Daily run incomplete" | one part did not come | Daily run says which. One missing part is no reason to go back: the evening after fetches it |
| A name "has no price tonight" | it moved by more than a quarter in a day | nothing: it is stored the evening after |
| Step 9: no push, but the notice is in the app | the phone's permission, or its push service | runbook, "The notification keys are incomplete"; Agents and Notifications say what this phone gets |
| The research did not run | the model's key, or its own monthly limit | the evening has prices and checks without it. Anthropic's console, by the Owner |
| Agents says "Not normal" | what it names | runbook, "Pentad asks you to look at Agents" |

**Stop and go back at once** when prices are plainly wrong for many names, when the journal does not add up, or when anything of the data
shows up where others can read it.

## The way back to sample data

1. A pull request that sets `DATA_SOURCE` to `demo` for `production`, and nothing else. About 10 minutes to the green deploy. **rollback** does not
   do this: it refuses a version with another `DATA_SOURCE`.
2. If it must be faster, and only then: the Owner turns the crons' work off by stopping the Workflow that runs, in Cloudflare, Workers & Pages,
   Workflows. That ends an evening half-way; the next one says so.
3. Every screen shows the sample again and says "Sample data". No evening starts.
4. **What was stored stays:** prices, news, the list, the runs and the journal. Nothing is deleted, and turning live data on again goes on
   from there. The passkeys stay too.
5. The row of ten practice evenings starts again (`docs/50-phases.md`).

Go back between evenings if it can wait: not between 21:15 and the end of the run.

## What is not known before the day

- Whether SEC answers the Worker with our contact address. The build session was refused by SEC's site, so its answers were
  never seen; the readers follow SEC's documentation.
- How long the real providers take, and so whether the first evening ends in 20 or in 75 minutes.
- Which rights the one-day token needs for `wrangler workflows trigger`. The deploy token was not tried for it. The Owner tries it at step 4.
- Whether the pictures come from the host that Alpaca's documentation shows.
