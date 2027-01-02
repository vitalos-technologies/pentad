# 11 Price alert

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/11-price-alert.png` (390 x 703 px) |
| Working copy | `design/reference/screens/11-price-alert.html` |
| Route | `/asset/:symbol/alert` |
| Bottom bar tab lit | Today |
| Data | `GET /api/alerts, POST /api/alerts` |
| Requirements | APP-112 |

## Purpose

Ask to be told when a price crosses a level.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Identity | logo, name, ticker, last price |
| Direction | Rises above or Falls below |
| Target price | minus and plus step by the price step; tapping the number edits it; the line below shows the distance from the last price |
| Chart | recent price with the target as a dashed line |
| Delivery | Frequency: Once, Daily or Always; Push notification on or off |
| Note and button | the alert only notifies; Create alert saves and opens Notifications |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- NOVA
- Paper mode
- Price alert
- Sample data
- Novaline Systems
- $412.60
- Rises above
- Falls below
- Target price
- $420.00
- +1.79% from last price
- Delivery
- Frequency
- Once
- Push notification
- This alert only sends a notification. It won’t place an order.
- Create alert

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| area at 10, 299 (371 x 94) | 10 Advanced chart |
| area at 8, 578 (374 x 57) | 12 Notifications |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** A target on the wrong side of the last price for its direction is refused: "NOVA is already above $410.00."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Existing alerts for the name are listed above the form with a remove control. For a name that has left the list, or has no price now, they stand alone, with a line that says why no new one can be set. That an alert never places an order stands behind the "i" of "Delivery".

## Acceptance

- In demo mode, `node scripts/design_check.mjs 11` puts the text within 6 px of the mockup (13 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
