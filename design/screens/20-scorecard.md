# 20 Scorecard

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/20-scorecard.png` (390 x 845 px) |
| Working copy | `design/reference/screens/20-scorecard.html` |
| Route | `/scorecard` |
| Bottom bar tab lit | Scorecard |
| Data | `GET /api/scorecard` |
| Requirements | APP-124 |

## Purpose

Is this better than doing nothing clever? The honest count.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Sub-header | which trial and week |
| Range | 30 days, 90 days, All |
| Legend and chart | Pentad against buy and hold for the range |
| Four figures | points ahead of buy and hold; hit rate with the count behind it; max drawdown; weeks into the 8 to 12 week trial |
| Check accuracy | each check's share of right final grades, with a bar |
| Recent calls | date, logo, the call, and its grade so far with the move |
| Your own trades | not in the mockup, and only once an order by hand has filled (ADR-036, rule 18): how many were bought and sold, how many are finished and with a gain, and what they brought together; never a grade or a share that was right |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Pentad
- Paper mode
- Scorecard
- Paper run · Week 6
- Sample data
- 30 days
- 90 days
- All
- Pentad +2.42%
- Buy & hold +1.10%
- +1.32 pts
- Ahead of buy & hold
- 57%
- 24 of 42 calls correct
- −4.1%
- Max drawdown
- 6 weeks
- 8–12 week paper trial
- Check accuracy
- Fundamentals
- 61%
- Sentiment
- 48%
- Technicals
- 66%
- Recent calls
- 28 Dec
- Buy NOVA
- Open
- 23 Dec
- Sell KITE
- Right
- · fell 5.4%
- 22 Dec
- Hold HELX
- Wrong
- · rose 2.0%

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Pentad +2.42% / Buy & hold +1.10%" | 03 Portfolio |
| "Check accuracy / Fundamentals" | 14 Daily run |
| "Open" | 15 Proposals |
| area at 7, 656 (378 x 36) | 19 Order history |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** Before 10 final grades: the hit rate reads "Not enough calls yet". Before the trial: "The paper trial has not started."
- **Error:** the block that failed shows "Could not load. Try again." with a retry; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Grades follow docs/34-journal-and-scorecard.md. A new trial segment starts a new week count and says why behind the "i" under the line; how long the trial lasts stands behind the one of its tile.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 20` puts the text within 6 px of the mockup (18 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
