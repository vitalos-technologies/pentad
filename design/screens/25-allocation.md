# 25 Allocation

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `25-allocation/` |
| Code | `apps/web/src/screens/allocation.tsx` |
| Route | `/allocation` |
| Bottom bar tab lit | Today |
| Data | `GET /api/allocation` |
| Requirements | APP-225, APP-251 |

## Purpose

What the account's value is made of at one moment: names, kinds, sectors and cash.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Portfolio, "Allocation", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| Value | the whole, and of when it is | 03 Portfolio |
| By stock | behind its "i" the most that a buy may bring one name to, and that nothing is sold for having grown past it; logo, ticker, name, weight and value, largest first, then cash; "Over 10%" in amber in place of the value for a name above the limit for a buy; a tap opens the position | 03 Portfolio |
| By kind, By sector | value and weight of each | 04 Position |

## Rules

- All weights are of one moment and one total, and always have two places.
- Whether a name is over the limit is worked out from cents and not from the weight shown.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).
- **Before Alpaca is connected:** "No value yet" (i) "Where your money is shows here once Alpaca is connected and has answered."
- **Nothing held:** cash alone, 100.00%.
- **A holding without a price:** "No price", "Not known", and in amber "Without a price, so not in the total: HELX" (i) what that does to the weights.

## Acceptance

- `apps/web/test/money.test.tsx` holds what it says and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
