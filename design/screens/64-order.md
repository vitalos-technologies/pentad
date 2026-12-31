# 64 Buy or sell

Written by hand: ordered by the Owner on 31 December 2026; there is no mockup.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/order.tsx`, `packages/core/src/ticket.ts` |
| Route | `/asset/:symbol/order`; the drawing takes `?side=sell` for a sale, the built page takes the name alone (ADR-036) |
| Bottom bar tab lit | Today |
| Data | `GET /api/assets/:symbol/ticket`, on the sample only |
| Requirements | APP-290 |

## Purpose

An order by the Owner's own hand, within the same limits as the agents' orders. The Owner said yes to it on 31 December 2026 and its rules are in ADR-036.
Until they are built it is a drawing on the sample, and nothing can be sent.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to the name, "Buy or sell", the mode pill, "Sample data" | 11 Price alert |
| Name | logo, name, ticker, price and change | 09 Asset detail |
| Side | Buy or Sell | 11 Price alert |
| For how much | an amount in dollars, what it buys, and 1%, 2%, 4% or the most the limits leave | 11 Price alert |
| Terms | order type, highest price, stop-loss, share of the portfolio and cash after | 17 Review order |
| Review | leads to the review with the passkey; over the most it says what the most is | 17 Review order |

A sale is the whole holding. Without one it says so.
