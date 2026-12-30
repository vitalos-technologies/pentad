# The first day of live data: a plan, not yet carried out

For the Owner and for the sessions that help. **Nothing here has been done, and none of it starts without the Owner's own word.** It is
about data only: the broker stays `fake`, the mode stays `paper`, and no order can leave (`docs/adr/020-practice-evenings.md`). The
commands and the reasons are in `docs/80-runbook.md`; this page has the order, the times and what good looks like.

**It happens in production, on `pentad.vitalos.co.uk`.** Preview cannot do it: it may not hold Alpaca's or Anthropic's keys (`services/worker/src/env.ts`),
so there it would collect nothing from either. That means there is no rehearsal on preview first. What stands in for one is the test
suite on made-up answers and the way back at the end of this page.

## What needs the Owner

| | What | When |
| --- | --- | --- |
| **YES** | "Turn live data on" | before step 0 |
| **HANDS** | two passkeys and the recovery code on paper | step 3, at once |
| **HANDS** | read the list of names, and say yes to it | step 5 |
| **HANDS** | two taps in the app, on Agents: "Build the first list" and "Use this list" | steps 4 and 6 |
| **HANDS** | "Proposal alerts" on, on the phone | step 7 |

No money is spent beyond what is there: the data costs nothing, and the model stops at $6.00 a day (`docs/60-capacity-and-budgets.md`).

## Before the day

All of these, or the day waits:

- Both live runs of the agents are green on the code that is live: the red team and the dry run (`PROGRESS.md`, Phase 3). The first evening lets
  the agents read real news, and by the settings of that day it is also the first practice evening.
- The Planner's own list for this day is done.
- `/api/health` of production is well and names no missing secret. It shows that `SEC_CONTACT_EMAIL` and the keys are there. It does
  not show that they work. **check-key** does, for each key that is in its list (`docs/reports/key-walk.md`); run it before the day. Alpaca is
  not in that list until the Owner's YES: that is step 0. SEC has no key, so its
  first call shows whether it takes the contact address.
- The workflow `hourly` has run for a whole day: Actions shows a `live version` about every hour, and one run of `hourly` that waits.
- The Owner has the app on the phone, at `pentad.vitalos.co.uk`.
- At least one night's export is there, and the Worker's own look at it says that it holds (the health report, `export_check`). **So far nobody has
  brought the database back by hand:** the way back from an export was tried only by that look and by tests. The practice by hand waits until before the paper
  account is connected (the Owner, 30 Dec 2026), because on this day there is nothing in the database yet that could be lost.
- Finnhub and CoinGecko may stay switched off (ADR-019). Then earnings dates, analysts' counts and coins' market values are missing, by
  choice, and the gate of Phase 1 stays red until the Owner has decided about them.
- Nothing else is merged that day.

**Which day:** a day on which the US market is open, begun by midday in the UK. On a weekend the evening has coins only. A Saturday also works
for the list alone: it is then built by itself at 06:30 UTC.

## One page to read first: SEC's own

SEC's site refuses the build session, so nobody here has read its pages. A search gives their words: at most 10 requests a second, a program
that says who it is, and free access for anyone. Pentad stays under 7 and sends its name and `SEC_CONTACT_EMAIL`. What nobody has seen is the
sentence about reuse. **The Owner**, or anybody with a browser, opens <https://www.sec.gov/about/privacy-information> and answers one question:

> Does it say that information on sec.gov is public and may be copied or passed on without SEC's permission?

Pentad stores SEC's data and gives it to the Claude API, so the answer matters for both. It goes into SEC's row in
`docs/reports/provider-terms.md` with the day, and CMP-006 can be ticked then. If the page has moved or says nothing of it, that is what is
written there.

## The day, step by step

Times marked "about" are worked out from the number of calls and made-up answers. Nobody has measured them on the real providers.

| Step | Who | What | How long | Good when | Where it is seen |
| --- | --- | --- | --- | --- | --- |
| 0 | a session, **after the Owner's YES** | put Alpaca into **check-key**, in a pull request of its own that the Security seat reads; then run **check-key** for Alpaca (`docs/reports/key-walk.md`) | on a day before, or an hour | "works". Otherwise the first list would be the first try of these keys | GitHub, Actions |
| 1 | a session | a pull request that sets `DATA_SOURCE` to `live` for `production`, and nothing else. **It is merged only when the Owner sits there with the phone in hand** | the checks and the deploy, about 10 minutes | the deploy is green | GitHub, Actions |
| 2 | a session | wait for **live version**, which runs by itself after the deploy. No passkey is made before it has ended | minutes | it says "ours" for production, and in the app "Sample data" is gone. The Owner can open `/api/health` in the signed-in browser too: `data_source: live` and `broker: fake`; Agents says "Not set up yet" for the broker | GitHub, Actions; the app |
| 3 | **the Owner**, at once | open the app, make two passkeys, write the recovery code on paper (runbook, "Going live with the data", step 4) | 5 minutes. **None made within 30 minutes: back to sample data, and another day** | exactly the two just made are listed, and no other | the app, Agents |
| | | Meanwhile the sample is gone | | "There is no real data here yet." on most screens. That is right | the app |
| 4 | **the Owner** | Agents, the card for the list of names: "Build the first list" | about 3 minutes, about 290 calls to SEC and 10 to Alpaca | the notice "The first list of names is ready to read" | Notifications; Agents |
| 5 | **the Owner** and the Planner | read it: how many names (150), who was left out and why | as long as it takes, within three days | nobody is missing who should be there | the same notice |
| 6 | **the Owner**, **after a YES to the list**, **by 21:00 UK at the latest** | the same card: "Use this list" | seconds | the notice "A new list of names is in use", on every device | Notifications; in Watchlist the names can be found and pinned, without a price yet |
| 7 | **the Owner** | pin the names to follow; Agents, "Proposal alerts" on, and say yes to the phone's question | 5 minutes | the phone is in the list of devices | Notifications, at the end |
| 8 | nobody | 21:15 UK: the first evening begins by itself | about 20 to 75 minutes, see below | "Run in progress" | Daily run |
| 9 | nobody | the evening ends | | "Research complete" on the phone, and a tap opens the run. "Daily run finished" with fewer than 150 is good too when the reasons are | the phone; Daily run |
| 10 | **the Owner** and a session | look round, by the list below | 15 minutes | | the app |
| 11 | nobody | 03:20 UTC: the export, and the look at the whole journal | minutes | no notice about either | Agents: no line "Not normal" |

### Steps 4 and 6: the card on Agents

The card is there while a list waits, with its names, who was left out and both buttons (`docs/47-api.md`, `/api/universe`). For the very first list,
when none waits yet, its button is "Build the first list". Three builds a day are allowed, and none from
15 minutes before the evening run until that has ended. Without the card both steps need a computer and a one-day Cloudflare token: the
runbook, "Let a list of names in". Nobody has tried which rights that token needs.

**The latest hour is 21:00 UK.** The evening begins at 21:15 with the list in force at that moment, and the app starts no build from 21:00 on.
So read the first list by 20:30: a wrong one can then still be built again (about 3 minutes), read and let in. After the evening it is too
late for that day, because the evening has used the calls. With no list in force at 21:15 the run ends at once and says "There is no list of names yet." Nothing
is lost, and the next evening tries again. A list that seems wrong is better left waiting than let in.

### What the first evening fetches

| | Calls | Allowed a day | Note |
| --- | --- | --- | --- |
| Alpaca | about 40 | 5,000 | the history of 500 sessions for each share and 700 days for each coin, ten names at a time; the day's prices; news |
| SEC | about 1,600, at worst about 3,800 | 5,000 | each company's last reports and their figures, never more than 400 a minute. This sets the time |
| FRED | 4 | 500 | the days of four economic releases |
| Claude | at most about 300 | $6.00 | the last run on 150 invented names cost $0.16 |

On made-up answers that take 0.3 s each, collecting took 13 minutes, 5 of them spent waiting for the closing prices. With a second for each
answer it took 35, and 69 in SEC's worst case. The research took 2 minutes on invented names. An evening over 20 minutes says so in its
note, and at 22:15 UK the app says "Daily run incomplete: It had not finished by 22:15 UK." On the first evening neither is a fault: the run
goes on. The second evening is an ordinary one, about 10 minutes.

**When SEC's day runs short, the list gives way and never the evening.** Builds may use the first 1,000 calls of the 5,000, enough for three; the other
4,000 are kept for the evening, which needs about 3,800 at worst. A build that would not fit is refused in the app before it begins: "The calls to
SEC that are left today are kept for the evening run. Try again tomorrow." One that is running stops there. So build the list before the evening:
after a first evening there is no room for another until the next day. A second evening's run on the same day might not fit either.

### Looking round afterwards (step 10)

- **Daily run:** ended, with how many of 150 were reviewed and what was missing. Nothing about Finnhub or CoinGecko counts as missing.
- **Shares without a price** (Daily run names them): none, or a few with a reason of their own. **More than 20, or all of them: back to sample data.** Then Alpaca
  most likely refused the whole question about prices, and in another way than we expect. The same for news: none at all from Alpaca on a weekday evening is wrong.
- **Today:** the pinned names with a price and its day. The portfolio has no value yet, because no broker is connected.
- **A share and its chart:** about two years of closes. Compare one close with the exchange's or another site's by eye.
- **A coin**, for example Bitcoin: the same. It shows that the slash in its name gets through.
- **Market news:** headlines with their source, a link that opens the story, and pictures. No picture at all means that they come from
  another host than the documentation says; the names' marks stand there instead. Tell the build.
- **The time of one filing** (Market news, source SEC EDGAR): open it, and compare with "Accepted" on SEC's own page of that filing, which is New York's time: five hours
  earlier than the UK's in winter. It should be the same moment. Some hours off is SEC's known fault, or our reading of it: tell the build, and don't go back for it,
  because no price, check or order goes by that time.
- **The event numbers:** `SELECT files, COUNT(*) FROM list_reads GROUP BY files` in Cloudflare's own console for the database. Most names say 8-K, the foreign ones 6-K. **Mostly
  empty** means that the SEC's numbers are not where we look: then no share can be bought, nothing else is wrong, and the build puts it right. The evening says it too:
  "Not whole: the SEC's event numbers, so the shares without them are not bought".
  And before the day: `SELECT COUNT(*) FROM sec_filings WHERE form = '8-K' AND items IS NULL` gives **0**. Each one counted is a filing stored before its numbers were
  read; it can't be filled in, and it holds its share back until it is 400 days old. Tell the build.
- **Calendar:** the Fed's decisions, the days from FRED, and FRED's notice at the foot.
- **Proposals:** empty. An evening without a broker is a practice evening: what it would have proposed is in its report in R2,
  `reports/practice/<date>.md`, and never on a screen.

**What may be written down in this repository** (it is public, ADR-013):

- **May:** that a step went well, times, counts (names reviewed, calls made), and our own error words.
- **May not:** which names are on the list or pinned, a price, a headline, a proposal of the practice evening or anything from its report, the
  Owner's address, a picture of a screen, and what a session finds wrong for as long as it is open. That goes to the Planner.
- The day itself is not announced here beforehand.

## What can go wrong

| What is seen | Most likely | What to do |
| --- | --- | --- |
| Step 0: **check-key** says "refused" or "no answer" | "refused" is the key; "no answer" says nothing about it | a new key (`docs/reports/key-walk.md`), or try later. Step 1 waits for "works" |
| Step 1: the deploy ends red and names a problem | a setting or a secret | way back, then put it right |
| Step 2: **live version** says "not ours", or nothing after half an hour | the deploy, or somebody else's version | make no passkey. Way back, and tell the Planner |
| Step 3: the app says that a passkey is already there, or lists one the Owner did not make | somebody else got through the sign-in | stop, make nothing, way back at once, and tell the Planner in the private chat |
| Step 4: "The list of names was not renewed", could not be finished | a provider did not answer, or SEC refuses us because of the contact address | the row of the build in `job_runs` names the step. Build once more. Twice the same: way back or wait; nothing is lost |
| Step 4: refused, "SEC's record of … could not be read whole" or "… had no usual price" | more than 3% of the names are unknown | the same. The limit is not loosened for it |
| Step 4: "The calls to SEC that are left today are kept for the evening run." | builds that failed and tried again used up the list's part of the day | the day waits until tomorrow. The evening still runs if a list is in force |
| Step 5: a large company is missing | it is not in the pool, or its record could not be read | the reason stands beside it. Do not let the list in; the build looks into it |
| Step 6: "This list has waited too long.", or "This is not the newest list any more." | older than three days, or a newer one is there | build again, or read the newer one |
| Step 8: nothing at 21:25, "Daily run incomplete: It had not started by 21:25 UK." | the cron did not start it | the runbook. The next evening tries again by itself |
| Step 8: "There is no list of names yet." | no list was let in by 21:15 | let it in; the next evening uses it |
| "It had not finished by 22:15 UK." | a slow first evening | wait for its end; the runbook only when it still runs at midnight |
| Step 9: "Daily run incomplete" | one part did not come | Daily run says which. One missing part is no reason to go back: the evening after fetches it |
| "… is called … now" or "… was taken over" | the share has another symbol, or is gone | nothing that evening. The new symbol goes into the pool (`config/universe.seed.json`), and a new list is built on a later day |
| A name "has no price tonight" | it moved by more than a quarter in a day | nothing: it is stored the evening after |
| Step 9: no push, but the notice is in the app | the phone's permission, or its push service | runbook, "The notification keys are incomplete"; Agents and Notifications say what this phone gets |
| The research did not run | the model's key, or its own monthly limit | the evening has prices and checks without it. Anthropic's console, by the Owner |
| Agents says "Not normal" | what it names | runbook, "Pentad asks you to look at Agents" |

**Stop and go back at once** when more than 20 shares have no price, when the app says that a passkey is already there or lists one the Owner did not make (then tell the Planner in
the private chat), when prices are plainly wrong for many names, when the journal does not add up, or when anything of the data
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

**A fault in the code that day** takes the same 10 minutes: every older version is on `demo`, so **rollback** refuses them all until a second version with
live data is there. It is put right by a pull request.

Go back between evenings if it can wait: not between 21:15 and the end of the run.

## What is not known before the day

- Whether SEC answers the Worker with our contact address. The build session was refused by SEC's site, so its answers were
  never seen; the readers follow SEC's documentation.
- Whether SEC's filing times are right. If they are some hours late, a filing counts from when Pentad saw it. Step 10 looks.
- Whether Alpaca refuses a whole question about bars or news for one name it does not know, as it does for latest prices. If it does, that name is left out. Step 10 looks.
- How long the real providers take, and so whether the first evening ends in 20 or in 75 minutes.
- Whether the pictures come from the host that Alpaca's documentation shows.
