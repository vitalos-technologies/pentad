# 04 Position

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/04-position.png` (390 x 703 px) |
| Working copy | `design/reference/screens/04-position.html` |
| Route | `/portfolio/:symbol` |
| Bottom bar tab lit | Today |
| Data | `GET /api/positions/:symbol` |
| Requirements | APP-105, APP-263 |

## Purpose

One holding in full: what it is worth, what protects it, and what the manager thinks now.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Identity | logo, name, ticker and quantity (shares or units), the manager's latest call; the name opens its page |
| Value and return | value; return in dollars and percent since the position opened |
| Last day | `last_day`: the change in dollars and per cent, "since" the last close or "on" the day that is over (APP-263); not in the mockup, and absent before the first close |
| Chart | the position's price since entry with the average cost as a dashed line; ranges 1D, 1W, 1M, 3M, 1Y, All; the chart itself opens Advanced chart, and a finger that moves across it reads its prices (APP-303) |
| Position details | average cost, last price, portfolio weight to two decimals, the resting stop-loss price |
| Manager view | the latest call's reason; opens the agents' report on this name (the walkthrough had the whole run) |
| Actions | Set alert (opens Price alert); History (opens Order history filtered to this name) |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Portfolio
- Paper mode
- Position
- Sample data
- Meridian Cloud
- MERI · 40 shares
- Hold
- $7,840.80
- +$440.80 (+5.96%)
- All time
- 1D
- 1W
- 1M
- 3M
- 1Y
- All
- Position details
- Average cost
- $185.00
- Last price
- $196.02
- Portfolio weight
- 7.66%
- Stop-loss
- $170.20
- Manager view
- Hold while earnings remain on track.
- Set alert
- History

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Manager view / Hold while earnings remain on track." | 33 Agent report |
| area at 197, 577 (188 x 51) | 19 Order history |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** If the stop is not resting: the Stop-loss row reads "Not working" in coral and a safety notice is raised (RSK-030).
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

1D uses the latest session's prices; other ranges use daily closes.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 04` puts the text within 6 px of the mockup (20 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
