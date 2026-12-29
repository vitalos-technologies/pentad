# Kickoff

Day 0 for Pentad: what the Owner does by hand (about 30 minutes), then the prompt that starts the build.
The build never blocks on a missing item below: it works against fakes and opens a needs-you issue instead.

## 1. By hand, once (the Owner)

| # | Do | Why | Where it goes |
| --- | --- | --- | --- |
| 1 | Create the public repo `vitalos-technologies/pentad` (ADR-013) and push this pack | the build's home | GitHub |
| 2 | Sign up at Alpaca; in the **paper** dashboard create an API key | the broker, prices and news | Actions secrets `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY`; the agent copies them to the Worker's secrets |
| 3 | In Cloudflare (the account that has Workers Paid): turn on Zero Trust (the free plan) if it is off, then create the API token described below | sign-in and deploys | Actions secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` |
| 4 | In the Anthropic Console: create an API key named `pentad` with a monthly limit (suggested $40) | the three AI agents | Actions secret `ANTHROPIC_API_KEY` |
| 5 | Free keys: Finnhub, FRED, CoinGecko (demo plan) | earnings dates, economic dates, coin sizes | `FINNHUB_API_KEY`, `FRED_API_KEY`, `COINGECKO_API_KEY` |
| 6 | Decide the email for sign-in and for the SEC contact header (default: your Vitalos work address) | Access policy; SEC asks for a contact | Actions **secrets** `OWNER_EMAIL`, `SEC_CONTACT_EMAIL` (logs are public, and only secrets are masked) |
| 7 | Connect the repo to Claude Code on your Team seat | the build | claude.ai/code |
| 8 | When 2 to 6 are in and you agree with ADR-014: Actions, **provision**, tick the box, Run workflow | creates the databases, buckets, sign-in and the Worker's secrets; safe to run again | GitHub |
| 9 | After the first deploy to production: open the app's address on your phone, sign in with the code sent to your email, then Share, Add to Home Screen | the app is on your phone | your phone |

**The Cloudflare token.** My Profile, API Tokens, Create Token, Custom token. Limit it to this one account, with these
account permissions and no others (names checked against Cloudflare's documentation on 29 Dec 2026):

| Permission | Level | Used for |
| --- | --- | --- |
| Workers Scripts | Edit | the Worker, its secrets and its address |
| D1 | Edit | the databases and their migrations |
| Workers R2 Storage | Edit | the buckets |
| Access: Apps and Policies | Edit | the sign-in in front of every address |
| Access: Service Tokens | Edit | the pass that lets CI read the health check and nothing else (ADR-014) |
| Access: Organizations, Identity Providers, and Groups | Read | finding the sign-in address and the one-time code method |

The app's address is on the Worker's page in Cloudflare (Workers & Pages, `pentad`). Public logs hide it.

Never paste a key into a chat or an issue: issues here are public. Put each one in GitHub (Settings, Secrets and
variables, Actions), then reply "done" on the needs-you issue that asks for it.

`CLAUDE_CODE_OAUTH_TOKEN` is one more Actions secret: the review bot uses it once the care kit is in.

Not needed on day 0: live Alpaca keys (Phase 10 at the earliest), an X API account (off), a domain (the Workers default
address is used until you choose one; DNS is yours to change).

## 2. What you will be asked, and when

| When | Question | If you say nothing |
| --- | --- | --- |
| Phase 2 | Which five names to pin? | the five largest US companies |
| End of Phase 4 | Go or no-go on the replay report? | the build continues against the fake broker; no paper orders are sent |
| Before Phase 9 | Are the go-live conditions right? Starting cash? | as written; $100,000 |
| Phase 10 | Go live? With what caps? | it stays paper |

Everything else has a default in `docs/99-open-questions.md`.

## 3. The kickoff prompt (paste into Claude Code in the repo)

```
Read CLAUDE.md, then docs/00-plan.md and docs/50-phases.md. Run `make pack-check` and `make test-core` to confirm the
pack is intact.

Build Pentad phase by phase, starting at Phase 0. For each phase: work through its unchecked lines in COMPLETION.md in
order, run the phase gate, record the result in PROGRESS.md, and start the next phase in the same session.

Work autonomously. Make reasonable assumptions, write them down, and keep going. One line before each major step.
Never block on a key or a decision: build against the fakes, open a needs-you issue, and continue.

You may stop only for:
1. the Owner stop at the end of Phase 4 (go or no-go on the report) and at Phase 10 (live);
2. anything in CLAUDE.md section 4;
3. three failed attempts at the same gate (write the blocker, then move to work that is not blocked).

The design is the Owner's mockup in design/mockups. Copy it. design/reference is a working copy to port from, and
`make design-check` measures how close you are.

End every session with Done / Needs approval / Blockers in PROGRESS.md and in chat.
```

## 4. First session, expected

Phase 0 in one sitting: workspaces and dependencies, CI green in under 5 minutes, the Worker and databases live behind
Access, the Today screen on your phone showing the mockup's sample data, and a list of everything created. If a key is
missing, that part runs on fakes and a needs-you issue says which key.
