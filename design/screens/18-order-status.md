# 18 Order status

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/18-order-status.png` (390 x 845 px) |
| Working copy | `design/reference/screens/18-order-status.html` |
| Route | `/orders/:id` |
| Bottom bar tab lit | Proposals |
| Data | `GET /api/orders/:id, POST /api/orders/:id/cancel` |
| Requirements | APP-122 |

## Purpose

Where an order is, and the way out.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Order card | name, order kind and account, state tag; filled quantity of total with a bar; limit price; cash reserved |
| Order timeline | risk checks passed, approved by you, waiting for market open with the next session's UK time, awaiting fill, then filled, cancelled or expired |
| Note | the price condition in plain words |
| Order history | link row |
| Cancel paper order | asks once more; shows the broker's final answer |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Proposals
- Paper mode
- Order status
- Sample data
- Buy NOVA
- Limit order · Alpaca paper
- Queued
- Filled shares
- 0 of 9.895
- Limit price
- $414.00
- Cash reserved
- $4,096.53
- Order timeline
- UK time
- Risk checks passed
- 21:42
- Approved by you
- 21:46
- Waiting for market open
- Next US session · 14:30 UK
- Awaiting fill
- The order can only fill at $414.00 or lower.
- Order history
- Cancel paper order

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Buy NOVA / Limit order · Alpaca paper" | 09 Asset detail |
| "Risk checks passed / 21:42" | 13 Agents |
| "Order history" | 19 Order history |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** After a fill the Cancel button is replaced by the stop-loss row: "Stop-loss resting at $380.90".
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

State tags: Queued (amber), Filled (mint), Cancelled or Expired (grey), Rejected (coral).

## Acceptance

- In demo mode, `node scripts/design_check.mjs 18` puts the text within 6 px of the mockup (22 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
