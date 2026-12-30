# Pentad: plan and technical design record (TDR)

Version 1.0, 29 December 2026. Owner: see `docs/01-glossary.md`. Status: approved for build ("Okay write the pack").
This is the plan; the numbered specs beside it are the detail. Requirement ids (`ENG-001` and so on) are defined in the
specs and collected in `COMPLETION.md`.

## 1. Where we landed

- **What it is.** One owner, his own Alpaca account. Five agents research every major name each evening, propose trades,
  and the Owner approves each one on his phone. Paper money first.
- **Name.** Pentad.
- **The five agents.** Fundamentals (AI), Sentiment (AI), Technicals (code), Portfolio manager (AI), Risk gate (code).
  The AI cannot override the code.
- **What it covers.** All the major names: the 100 largest US companies, the 30 largest global companies with a US
  listing, and the 20 largest coins Alpaca trades. 150 names; each count is a setting (ADR-004).
- **"Your five".** The five names pinned to the Today screen. A pin is not a limit: every name in the universe is
  researched daily and any of them can be proposed (ADR-004).
- **Design.** The Owner's 20-screen walkthrough mockup, copied as closely as possible (ADR-010).
- **Data.** Prices and news from Alpaca; company filings from SEC EDGAR; earnings dates, analyst changes and backup news
  from Finnhub; economic dates from FRED; coin sizes from CoinGecko. News is exactly three sources: Alpaca's feed,
  Finnhub, SEC filings. X is off (Owner, 29 Dec 2026; ADR-008).
- **Stack.** Cloudflare only: Workers, Workflows, D1, R2, Access. TypeScript everywhere. No server, no Docker, no
  Supabase, no Python (ADR-001, ADR-002, ADR-003).
- **AI.** Claude API powers the agents, inside a daily spend cap. Claude Code on the Team seat builds it.
- **Repo.** `vitalos-technologies/pentad`, public so that GitHub-hosted runners are free (Owner, 29 Dec 2026; ADR-013).
- **Money.** Paper only until a pre-registered 8 to 12 week trial passes and the Owner says go in writing (ADR-006,
  ADR-009).
- **One user.** Built for the Owner alone. The database carries an `account_id` so more users later is not a rebuild,
  but nothing else is built for them, and opening it to others needs legal advice first (ADR-007).

## 2. The product in one page

Every evening at 21:15 UK, after the US close, a run starts:

1. **Collect.** Code fetches the day's prices, news, filings, earnings dates and analyst changes for all 150 names.
2. **Technicals.** Code checks each name's price against its rising 200-day average.
3. **Fundamentals and Sentiment.** For each name, code builds a fact sheet; an AI agent reads it and returns a verdict
   with reasons. The agents fetch nothing and can only cite what is on the sheet.
4. **Portfolio manager.** One AI agent sees the open positions, the pinned five and the strongest candidates, and
   returns buy, hold or sell with a size and reasons.
5. **Risk gate.** Code checks every proposal against five limits. A proposal that fails is blocked and shown as blocked.
6. **Proposals.** What passes waits for the Owner. He taps Approve, reviews the order, confirms. Code runs the risk gate
   again, then sends a paper order to Alpaca with a stop-loss.
7. **Journal and scorecard.** Everything is written to a locked record. Each call is graded later against what the price
   did, and the whole run is compared with simply buying and holding.

The app is a phone-first PWA with four tabs (Today, Proposals, Scorecard, Agents) and 20 screens
(`docs/10-product-spec.md`, `design/screens/`).

## 3. Architecture

```
          phone (PWA, installed)                     Cloudflare                          outside
  +------------------------------+     +-------------------------------------+    +-------------------+
  | apps/web: React, static files| --> | Access: only the Owner's email      |    | Alpaca: orders,   |
  | 20 screens, offline shell    |     | Worker (Hono API)  <--> D1 (SQLite) | -> | prices, news      |
  | Web Push notifications       | <-- | Cron Triggers -> Workflow (daily run)|   | Claude API: agents|
  +------------------------------+     | R2: raw payloads, daily manifests   | -> | Finnhub, SEC,     |
                                       +-------------------------------------+    | FRED, CoinGecko   |
                                                                                  +-------------------+
```

- **One Worker** serves the API, runs the crons and hosts the Workflow. Static files are served by the same Worker's
  assets binding. Detail: `docs/20-architecture.md`.
- **The daily run is a Workflow**: durable steps with retries, so a failed provider call retries that step, not the run.
- **Nothing runs on the Owner's machines.** The agents' thinking runs at Anthropic, the code at Cloudflare, the orders
  at Alpaca, the app on the phone, the build in Claude Code and GitHub.

## 4. The engine

Detail: `docs/30-engine-spec.md`, `docs/31-agents.md`, `docs/33-risk-gate.md`.

- **Universe**: rebuilt monthly by code from Alpaca's tradable list, ranked by market value; versioned, so any past day
  can be replayed with the list as it was.
- **Signals**: each check ends as `+`, `=` or `-` per name (the `F+ S+ T=` tags on the Today screen).
- **Candidates**: code ranks names by agreement of the three checks. The manager sees open positions, the pinned five
  and the top 12 candidates. It can only propose a Buy when at least two checks are `+` and none is `-`.
- **Sizing**: 4% of portfolio value per new position by default, never above the 10% position limit.
- **Risk gate**: position limit 10%, stop-loss attached (8% below entry), at most 3 new trades a day, no new buys after
  a 2% daily loss, kill switch.
- **Orders**: limit buys for shares (Day), market for coins and for sells (limit for coin buys since 29 Dec 2026, ADR-015); the stop is a separate resting order placed
  after the fill; the engine reconciles with Alpaca after every action.
- **Carry-forward**: if nothing on a name's fact sheet changed since the last run, the last verdict is reused and
  marked as reused. This keeps cost down and the journal honest.

## 5. Data strategy

Detail: `docs/40-data-spec.md`. One table of who supplies what:

| Need | Source | Cost | Limit that matters |
| --- | --- | --- | --- |
| Daily prices, latest prices, tradable list, market calendar | Alpaca market data | free with the account | 200 calls a minute; real-time from one exchange only |
| News with pictures | Alpaca News (Benzinga) | free with the account | same plan limits |
| Backup company news, earnings dates, analyst changes, market value | Finnhub free tier | free | about 60 calls a minute |
| Company filings and financial facts | SEC EDGAR | free, no key | 10 requests a second, must send a contact header |
| Economic release dates | FRED | free key | generous |
| Coin market value and names | CoinGecko demo plan | free | 10,000 calls a month, attribution required |
| Posts | X API | off; $0.005 a post if ever turned on | Owner's approval to spend |

Every figure above is in `docs/40-data-spec.md` section 9 with the date it was checked and whether Phase 0 must
re-check it.

## 6. Running free, and when paying becomes worth it

Detail and triggers: `docs/60-capacity-and-budgets.md`.

| Item | Expected | Cap or trigger |
| --- | --- | --- |
| Cloudflare (already paid, $5 a month) | inside the included amounts | spending alert at $10; report before any add-on |
| Claude API for the agents | about $0.20 a day at 150 names | hard cap `AI_DAILY_BUDGET_USD` = $6.00, so at most $186 in a month of 31 days; the run degrades, never overspends |
| Alpaca, Finnhub, SEC, FRED, CoinGecko | $0 | a paid data plan is proposed only if a gate proves the free feed is the blocker |
| X posts | $0 (off) | Owner's approval; $2 a day covers the pinned five and open positions |
| GitHub Actions | inside the free minutes | suite under 5 minutes; alert at 70% of the monthly minutes |

## 7. Phase plan and gates

Detail: `docs/50-phases.md`. Each phase ends with `make gate PHASE=n`.

| Phase | What exists at the end | Owner stop |
| --- | --- | --- |
| 0 Foundations | repo, CI, Worker and D1 live behind Access, the app shell showing Today with sample data | no |
| 1 Data | universe, prices, news, filings, calendars flowing into D1 and R2 within budgets | no |
| 2 Technicals, Discover and replay | the trend check on every name, market movers, a walk-forward replay of the code-only rules | no |
| 3 Research agents | Fundamentals and Sentiment verdicts with validators, safety tests, cost inside the cap | no |
| 4 Manager, risk gate, journal | proposals, blocks, the locked journal, a replay report | **yes: go or no-go on the report** |
| 5 Alpaca paper pipeline | approve, order, fill, stop, reconcile, cancel, history | no |
| 6 The app | all 20 screens on real data, matching the mockup | no |
| 7 Alerts and phone approvals | price alerts, reminders, push, the notifications centre | no |
| 8 Ops | monitoring, backups, runbook, kill-switch drill | no |
| 9 Paper launch | the 8 to 12 week trial starts; rules frozen | no (the Owner is told; nothing to decide) |
| 10 Live gate | a live-readiness report | **yes: the Owner's written word and his funding** |

Build time is days to a couple of weeks of Claude Code sessions. The 8 to 12 weeks is the paper trial, not the build.

## 8. The autonomous build harness

`CLAUDE.md` (standing orders), `KICKOFF.md` (day 0), `COMPLETION.md` (one line per requirement), `PROGRESS.md` (ledger),
`gates/` (thresholds the agent may not lower), `REVIEW.md` (what a review must catch), the needs-you loop
(`scripts/inbox.sh`), Pulse reporting (`.pulse/`), `scripts/pack_check.mjs` (the pack checks itself in CI), and the
Vitalos care kit, installed in Phase 0 with the `vitalos-care:set-up` skill.

## 9. Where the build runs

Claude Code cloud sessions on the Owner's Team seat, against GitHub-hosted runners. No self-hosted runner, no VM. Tests
use an in-process SQLite and the Workers test pool, so the whole suite fits the 5-minute budget.

## 10. Provisioning checklist (day 0, by hand)

In `KICKOFF.md`: create the repo; an Alpaca account and paper keys; a Cloudflare API token scoped to this project;
an Anthropic API key with a monthly limit; free keys for Finnhub, FRED and CoinGecko; a contact email for SEC's header.

## 11. Approval envelope

Pre-approved and forbidden actions are in `CLAUDE.md` sections 3 and 4. In short: anything free, private and reversible
is pre-approved; money, live trading, risk limits, public exposure and deletions need the Owner's word.

## 12. Compliance guardrails

Detail: `docs/90-compliance.md`. This is not legal advice. Pentad is a personal tool for the Owner's own account. It
gives no advice to anyone else and has no other users. Before anyone else uses it, or before it is marketed, a UK
solicitor must review it. Copy rules ban promises of profit. Every screen shows paper mode while it is paper.

## 13. Assumptions and open questions

All in `docs/99-open-questions.md`. The ones that shape the build:

- **A-001** "Major" means 100 US + 30 US-listed global + 20 coins, by market value. Settings, not code.
- **A-002** The pinned list has five slots, as the mockup shows. One setting to raise.
- **A-003** Every order needs the Owner's approval during the paper trial, as the mockup shows.
- **A-004** Sentiment reads news, not X posts. Where the mockup says "on X", the live app says "in the news".
- **A-005** Over-the-counter global names stay off until Phase 1 proves the price feed covers them.
- **A-006** Pentad lives in the Cloudflare account that already has Workers Paid.
- **Q-001** Which five names start pinned? Default: the five largest US companies on the first universe build.
- **Q-002** Is there an original vector of the logo? Default: the redraw in `design/brand/`.

## 14. What this plan deliberately leaves out

Options, short selling, margin, intraday trading, a second broker, other users, billing, a marketing site, native
apps, trained models. Each is in `docs/99-open-questions.md` under "Later", with what would have to be true first.
