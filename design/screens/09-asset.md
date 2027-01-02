# 09 Asset detail

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/09-asset.png` (390 x 845 px) |
| Working copy | `design/reference/screens/09-asset.html` |
| Route | `/asset/:symbol` |
| Bottom bar tab lit | Today |
| Data | `GET /api/assets/:symbol` |
| Requirements | APP-110, APP-316 |

## Purpose

One name's case: price, trend, and what each check said and why.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Header | back link; the Sample data label sits here on this screen; the star is filled while it is on the watchlist, and one tap adds or removes it |
| Identity | logo, name, ticker, the manager's call |
| Price | last price and day change, with its time; while the market is open they change by themselves (APP-311) |
| Chart | price as a lime area against its 200-day average as a dashed line, or as candles, with even prices at its side (APP-316) and its ranges below it and, behind an "i", which line is which; the frame opens Advanced chart (ADR-034). 1D and 1W are drawn from bars within the day, with the ends of their time below, and "Line to 18:25 UK" where the price over them is later (APP-303). A finger that moves across reads the prices: a fine line, a dot, and a tag with the price and its day in the row of the big price, which makes room until the finger is lifted |
| Research | how many checks agree; Fundamentals with its label and summary; Sentiment with its bullish share, a bar and the bull and bear cases; Technicals with its label and sentence; below them "Intelligence", which opens 69, as Sentiment does (APP-302) |
| Proposal card | shown only when a proposal for this name waits; opens Proposals |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Sample data
- Novaline Systems
- NOVA
- Buy
- $412.60
- +1.8% today
- Price
- 200-day average
- Research
- 3 of 3 agree
- Fundamentals
- Positive · 7/10
- Revenue rose 31% year over year. Guidance is up and three analysts raised targets.
- Sentiment
- 62% bullish
- Bulls see strong demand. Bears question the valuation.
- Technicals
- Pass
- 12% above the 200-day average, which has risen for 9 weeks.
- Buy NOVA · 4% of portfolio
- Review paper proposal

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "200-day average" | 10 Advanced chart |
| "Fundamentals / Positive · 7/10" | 07 Market news |
| "Technicals / Pass" | 10 Advanced chart |
| "Buy NOVA · 4% of portfolio / Review paper proposal" | 15 Proposals |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** A check with no verdict reads "No verdict" with the reason (No data, Not enough news, Not enough history). A reused verdict reads "Unchanged since 27 Dec".
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

With X off, Sentiment is from news. Technicals text is built by code (ENG-021). Among the newest news stands at most one article of Pentad's own that names the stock, marked Pentad, and it opens in the app (APP-309).

## Acceptance

- In demo mode, `node scripts/design_check.mjs 09` puts the text within 6 px of the mockup (13 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
