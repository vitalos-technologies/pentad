# 30 Trade ledger

Written by hand: this screen has no mockup (ADR-026). It is a list of rows by day (`design/components.md`).

| | |
| --- | --- |
| Route | `/trades` |
| Bottom bar tab lit | Today |
| Opened from | Order history, Position (with its ticker in the search), the menu |
| Data | `GET /api/trades?filter=&q=&before=`; the export is `GET /api/trades/export.csv` with the same filter and search |
| Requirements | APP-230, APP-253 |

## Purpose

What was really bought and sold, fill by fill, and what the broker took for it. Order history has the orders, also those that bought nothing.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Search | by ticker, in the Worker, so over every page |
| Filter | All, Buys, Sells, Fees |
| Rows by day | logo, "Buy NOVA", quantity at price, "Part 1 of 2" where an order filled in more than one, the time; the amount at the right, hidden with the other amounts. A tap opens the order |
| Show older | the next 40 |
| Export this list | CSV of all that the filter and the search let through, every page of it |

A trade made in Alpaca's own app says "Outside Pentad" and leads nowhere, because it has no order here. A fee comes by the day, so it has no time and
says "For the whole day"; it is never divided over fills. One taken in the coin shows how much of the coin, and no amount. What the broker did not say is "—".

## States

- **Loading, error, offline:** as on every screen (`design/states.md`).
- **Empty:** "Nothing was bought or sold yet."; with a filter or a search "Nothing matches."
