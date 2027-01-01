# 24 Cash ledger

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `24-cash-ledger/` |
| Code | `apps/web/src/screens/cash-ledger.tsx`; `services/worker/src/routes/cash.ts` |
| Route | `/cash` |
| Bottom bar tab lit | Portfolio |
| Data | `GET /api/cash` |
| Requirements | APP-224 |

## Purpose

How much cash there is, what is held back, and everything that changed it since the start.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Portfolio, "Cash ledger", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| Search and filter | by name; all, trades, income and fees, transfers, other | 19 Order history |
| Cash | the cash at Alpaca and by Pentad's records, what is held back, the buying power. When the two are apart, "The two are not the same", why that can be behind the "i" (ADR-029), and the way to Reconciliation | 13 Agents |
| Movements | the cash at the start, then a line for each change by day: what it was, the cash after it, the amount. A fill opens its order | 19 Order history |

## Rules

- It adds up the rows that reconciliation adds up (BRK-030), so the two cannot come to different figures.
- Each thing is there once. A split, or shares that moved, change no cash and are no line.
- What is held back is the risk gate's own figure and no line: no cash has moved. An order that is cancelled just no longer holds any.
- Buying power is the cash at Alpaca less what is held back. If either isn't known, it is "Not known".
- Alpaca gives some bookings a day and no time. They stand at the beginning of that day and say "No time given".
- The cash after a line is by all lines, whatever is filtered.
- Amounts follow the eye on Today (APP-015).

## States

- **Ready**, with "Show older" while there is more.
- **Unchanged:** "Nothing has changed it since."
- **Nothing of a kind:** "Nothing of this kind has changed it."
- **Not connected:** "Alpaca is not connected, so only Pentad's own records are here."
- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `services/worker/test/cash.test.ts` holds each kind, the pages and what can't be read, on the fake broker and beside reconciliation.
- `apps/web/test/cash-ledger.test.tsx` holds the words and the hidden amounts; `apps/web/test/new-screens.browser.mjs` opens it at phone size.
