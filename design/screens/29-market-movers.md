# 29 Market movers

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are for the branch `claude/screens`, `29-market-movers/` |
| Code | `apps/web/src/screens/market-movers.tsx` |
| Route | `/movers` |
| Bottom bar tab lit | Today |
| Data | `GET /api/movers?period=today\|week\|month` |
| Requirements | APP-229 |

## Purpose

What rose and what fell most between two closes, and which closes those are.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Discover, "Market movers", "Paper mode", "Sample data" on sample data | 05 Discover |
| Chips | One day, One week, One month; Shares or Coins; the choice is still there on the way back | 05 Discover |
| Line | the two days, "28 Dec against 24 Dec" (i) that these are US closes, or for coins the prices at midnight UTC, and what happened since is not in it |  |
| Rose most, Fell most | ten of each, largest first: logo, ticker, name, whether held or pinned, the close, the move; a tap opens the name | 05 Discover |
| Lines | how many did not move, and how many are not ranked because a close is missing |  |
| Credit | "Powered by CoinGecko API" under the coins, when its market values chose them (DAT-043) | 05 Discover |
| Show all | every name; absent when there are ten or fewer of each |  |

## Rules

- A close is never called a move of today: the running session is not in it.
- Shares and coins are never in one ranking: their days differ.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).
- **Another period:** the loading blocks stand under the choice until its own ranking is here.
- **Nothing to rank:** "No two closes to compare yet." Where nothing rose or fell: "None."
- **Left out:** "3 not ranked: a close is missing."

## Acceptance

- `apps/web/test/later.test.tsx` holds what it says and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
