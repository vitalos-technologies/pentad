# 27 Portfolio history

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `27-portfolio-history/` |
| Code | `apps/web/src/screens/portfolio-history.tsx` |
| Route | `/portfolio-history` |
| Bottom bar tab lit | Today |
| Data | `GET /api/portfolio-history?day=YYYY-MM-DD` |
| Requirements | APP-227, APP-251 |

## Purpose

What was held at a past US close, from what was stored then.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Portfolio, "Portfolio history", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| The day chosen | (i) when it was read; value, cash, each holding with its number, value and weight; a tap opens the name | 03 Portfolio |
| Since the close before | trades, dividends, fees, payments and splits, and which of them were made outside Pentad | 19 Order history |
| US closes | each day New York traded, newest first, with its value and the change; a tap shows that day above, whose date is then lime | 19 Order history |

## Rules

- A day without a record is a gap, and nothing stands in for it.
- Only the date of the chosen day is lime; mint and coral mean up and down.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).
- **Before the first close:** "Starts with the first US close" (i) "Pentad writes down what you hold each time New York closes. The first day shows here once Alpaca is connected."
- **A day that was not stored:** "Not stored" in the list; "What was held then is not known." (i) "Pentad has no record of this day."
- **The first day stored:** "The first day stored"

## Acceptance

- `apps/web/test/money.test.tsx` holds what it says and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
