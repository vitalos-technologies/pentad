# 26 Profit and loss

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `26-profit-loss/` |
| Code | `apps/web/src/screens/profit-loss.tsx` |
| Route | `/profit-loss` |
| Bottom bar tab lit | Today |
| Data | `GET /api/profit-loss?range=30\|90\|all` |
| Requirements | APP-226, APP-251 |

## Purpose

The change in value between two US closes, and what it came from, to the cent.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Portfolio, "Profit and loss", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| Range | 30 days, 90 days, All; kept on the way back | 20 Scorecard |
| Change | the change in value, and between which days (i) with the value at each close | 20 Scorecard |
| Where it came from | gains made by selling, change in what is held, dividends, fees, money paid in or taken out, what is not explained; they add up to the change | 04 Position |
| By stock | gain or loss of each name, largest first, with what was made and what is open; a tap opens the name | 03 Portfolio |
| Closed positions | link row | 03 Portfolio |

## Rules

- Money you pay in is not a gain, and money you take out is not a loss, so it has a line of its own.
- What no record explains is named and is in no gain.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).
- **No two closes yet:** "Starts with the second US close."
- **Another range:** the loading blocks stand under the choice until its own figures are here; those of the range before never stand under it.
- **A cost that is not known:** the gains made and those still open stand as one figure, and "Cost not known: MERI" (i) says why.
- **Not explained:** an amber line names the holdings and the cash (i) that no record says where it came from.

## Acceptance

- `apps/web/test/money.test.tsx` holds what it says and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
