# 19 Order history

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/19-order-history.png` (390 x 703 px) |
| Working copy | `design/reference/screens/19-order-history.html` |
| Route | `/orders` |
| Bottom bar tab lit | Today |
| Data | `GET /api/orders, GET /api/orders/export.csv` |
| Requirements | APP-123 |

## Purpose

Every order Pentad sent, and anything done outside it.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Search and filter | by ticker; the sliders icon opens date range and side |
| Chips | All, Pending, Filled, Cancelled |
| Days | orders grouped by London day: logo, side and ticker, quantity and type, amount, state |
| Export activity | downloads a CSV of orders, fills, dividends and fees |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Portfolio
- Paper mode
- Order history
- Sample data
- Search by ticker
- All
- Pending
- Filled
- Cancelled
- 28 Dec
- Buy NOVA
- 9.895 shares · Limit
- $4,096.53
- Queued
- 23 Dec
- Sell KITE
- 100 shares · Market
- $2,510.00
- Buy HELX
- 10 shares · Limit
- 18 Dec
- Buy MERI
- 40 shares · Limit
- $7,400.00
- Buy ORBT
- 100 units · Limit
- $5,400.00
- Export activity
- CSV

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| area at 97, 132 (95 x 44) | 18 Order status |
| "28 Dec / Buy NOVA / $4,096.53" | 18 Order status |
| "40 shares · Limit / Buy ORBT / $5,400.00" | 04 Position |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** "No orders yet."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Stop orders appear only when they fill. Trades made in Alpaca's own app are marked "Outside Pentad" (BRK-032).

## Acceptance

- In demo mode, `node scripts/design_check.mjs 19` puts the text within 6 px of the mockup (26 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
