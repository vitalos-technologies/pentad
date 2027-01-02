# 10 Advanced chart

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/10-advanced-chart.png` (390 x 703 px) |
| Working copy | `design/reference/screens/10-advanced-chart.html` |
| Route | `/asset/:symbol/chart` |
| Bottom bar tab lit | Today |
| Data | `GET /api/assets/:symbol/bars` |
| Requirements | APP-111 |

## Purpose

A closer look at price for the Owner who wants one; nothing here trades.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Identity and price | logo, name, bell (opens Price alert), full-screen toggle, price and day change |
| Toolbar | interval, chart type, indicators, drawing |
| Chart | candles, the 200-day average in purple with its value tag, a dashed last-price line with its tag, volume bars, date labels. A finger that moves across reads the closes with their days (APP-303); while a line is being drawn, a tap places it |
| Ranges | 1D, 1W, 1M, 3M, 1Y, All. 1D and 1W have bars within the day, and the toolbar says how long one is in place of the interval (APP-303) |
| Trend check | the Technicals result with its two numbers |
| Set price alert | opens Price alert |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- NOVA
- Paper mode
- Advanced chart
- Sample data
- Novaline Systems
- $412.60
- +1.8% today
- 1D
- fx
- Indicators
- 200-day average
- Volume
- 1W
- 1M
- 3M
- 1Y
- All
- Trend check
- Pass
- Above 200-day average
- 12%
- Average rising for
- 9 weeks
- Set price alert

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| area at 306, 67 (42 x 53) | 11 Price alert |
| "Novaline Systems" | 09 Asset detail |
| area at 6, 580 (381 x 57) | 11 Price alert |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** Fewer than 200 closes: the average line is absent and Trend check reads "Not enough history".
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

The charting library loads only here (APP-011). Version one's indicators menu offers the 200-day average and volume; drawing is a horizontal line.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 10` puts the text within 6 px of the mockup (14 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
