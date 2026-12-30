# 31 Closed positions

Written by hand: this screen has no mockup (ADR-026). It is a list of rows by day (`design/components.md`).

| | |
| --- | --- |
| Route | `/closed-positions` |
| Bottom bar tab lit | Today |
| Opened from | Order history, Trade ledger, Profit and loss, the menu |
| Data | `GET /api/closed-positions?before=` |
| Requirements | APP-231, APP-251, APP-253 |

## Purpose

How each holding that is over came out, and how long it lasted.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Line | what a row is, and that gains and losses are before fees and dividends: those come by the day and have their own lines on Profit and loss |
| Rows by the day of the last sale | logo and ticker; the outcome in percent, days held and the first day, the number of fills; the outcome in dollars at the right, hidden with the other amounts. A tap opens Trade ledger with that name, where its fills are |
| Show older | the next 40 |
| Trade ledger, Profit and loss | link rows |

A part sale closes nothing, and a later buy begins a new row. A coin counts as sold when what is left is no more than its fee, or a crumb worth less
than the smallest order; the crumb keeps its cost. When the last stored holding shows more than that, the position is not closed and is not here
(`packages/core/src/periods.ts`).

The outcome is "—" and "Outcome not known" when shares came or went without a trade, or were bought in no record. A name of which nothing is held any
more although no record says how is named in a line above the list.

## States

- **Loading, error, offline:** as on every screen (`design/states.md`).
- **Empty:** "No position has been closed yet."
