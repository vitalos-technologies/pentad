# 03 Portfolio

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/03-portfolio.png` (390 x 845 px) |
| Working copy | `design/reference/screens/03-portfolio.html` |
| Route | `/portfolio` |
| Bottom bar tab lit | Today |
| Data | `GET /api/portfolio` |
| Requirements | APP-104, APP-263, APP-264 |

## Purpose

What is owned, in what proportion, and how each holding has done.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Value and return | value with cents; return since the trial's start |
| Last day | `last_day`: the change in dollars and per cent, "since" the last close or "on" the day that is over (APP-263); not in the mockup, and absent before the first close |
| Largest change | `last_day.largest`: the name that changed the most in dollars, with its amount (APP-264); which, never why |
| Invested and cash | sum of positions at the latest prices; cash from the broker |
| Investment mix | a donut of holdings by value; whole percentages by largest remainder so they sum to 100; the centre counts assets; beyond six holdings the smallest are grouped as Other |
| Holdings | each position: logo, ticker, name, value, all-time return; opens Position |
| Order history | link row |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Paper mode
- Portfolio
- Sample data
- $102,420.00
- +2.42% since start
- Invested
- $17,977.80
- Cash
- $84,442.20
- Investment mix
- assets
- MERI
- 44%
- ORBT
- 32%
- HELX
- 24%
- Holdings
- Value / Return
- Meridian Cloud
- $7,840.80
- +5.96%
- Orbit · Crypto
- $5,730.00
- +6.11%
- Helix Biologics
- $4,407.00
- −2.07%
- Order history

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "MERI" | 04 Position |
| "$7,840.80 / Meridian Cloud / +5.96%" | 04 Position |
| "Order history" | 19 Order history |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** No holdings: the mix card reads "All cash" and Holdings reads "Nothing held yet."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Values come from Alpaca's account and positions, reconciled (BRK-030).

## Acceptance

- In demo mode, `node scripts/design_check.mjs 03` puts the text within 6 px of the mockup (26 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
