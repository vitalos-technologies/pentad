# 17 Review order

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/17-review-order.png` (390 x 703 px) |
| Working copy | `design/reference/screens/17-review-order.html` |
| Route | `/proposals/:id/review` |
| Bottom bar tab lit | Proposals |
| Data | `POST /api/proposals/:id/approve, POST /api/proposals/:id/confirm` |
| Requirements | APP-120, APP-121 |

## Purpose

The exact order, before it is sent.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Order card | name; market state; maximum cost; quantity times limit; cash before and after |
| Order details | order type, limit price, stop-loss, how long it is good for, account |
| Risk result | the second gate pass |
| What happens next | queues for the next session when the market is closed; a fill is not promised |
| Confirm paper order | sends once; opens Order status |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Proposals
- Paper mode
- Review order
- Sample data
- Buy NOVA
- Novaline Systems
- Market closed
- Maximum cost
- $4,096.53
- 9.895 shares × $414.00
- Available cash
- $84,442.20
- After order
- $80,345.67
- Order details
- Order type
- Limit buy
- Limit price
- $414.00
- Stop-loss
- $379.60
- Time in force
- Day
- Account
- Alpaca paper
- 5 of 5 risk checks passed
- Queues for the next US session. A fill is not guaranteed.
- Confirm paper order
- No real money moves.

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Buy NOVA / Market closed / Novaline Systems" | 09 Asset detail |
| "5 of 5 risk checks passed" | 13 Agents |
| area at 8, 535 (374 x 56) | 18 Order status |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** If the re-check fails: the button is replaced by the failed check and "Nothing was sent."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Market state reads Market open or Market closed from Alpaca's clock. A coin buy shows "Limit order" (ADR-015), a coin sale "Market order", and neither has a queue note.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 17` puts the text within 6 px of the mockup (25 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
