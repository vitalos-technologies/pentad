# 15 Proposals

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/15-proposals.png` (390 x 845 px) |
| Working copy | `design/reference/screens/15-proposals.html` |
| Route | `/proposals` |
| Bottom bar tab lit | Proposals |
| Data | `GET /api/proposals` |
| Requirements | APP-117, APP-118 |

## Purpose

The decision screen: what is proposed, why, and whether the limits allow it.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Sub-header | how many wait and when they were made |
| Proposal card | name, call; position size in percent and dollars; limit price; stop-loss with its distance; broker account |
| Why this trade | one line from each check; the one that is against it or undecided says so in its row, and a figure against it has a row of its own; Sentiment and what speaks against it open the agent report at their part |
| Risk checks | the five checks with their values; the heading opens Agents |
| Actions | Approve paper trade (opens Review order); Skip (records the skip) |
| Footnote | paper mode statement |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Pentad
- Paper mode
- Proposals
- 1 waiting · Today, 21:42
- Sample data
- Buy NOVA
- Novaline Systems
- Buy
- Position
- 4% · $4,097
- Limit price
- $414.00
- Stop-loss
- $379.60 · −8%
- Broker
- Alpaca paper
- Why this trade
- Revenue up 31%, guidance raised
- 62% bullish on X
- 12% above a rising 200-day average
- Risk checks
- 5 of 5 passed
- Position limit
- 4% of 10%
- Stop-loss attached
- −8%
- New trades today
- 1 of 3
- Daily loss
- 0.2% of 2%
- Kill switch
- Off
- Agents cannot override these checks.
- Approve paper trade
- Skip
- Paper mode · No real money moves

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Buy NOVA / Novaline Systems" | 09 Asset detail |
| "Revenue up 31%, guidance raised" | 07 Market news |
| "12% above a rising 200-day average" | 10 Advanced chart |
| "Risk checks / 5 of 5 passed / Position limit" | 13 Agents |
| area at 9, 682 (259 x 55) | 17 Review order |
| "Skip" | 01 Today |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** "Nothing to review. Next run tonight at 21:15 UK." Recently blocked proposals are listed below with a link to Risk review.
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Several proposals stack as cards, strongest first. The Sentiment line opens the name's intelligence, 69 (APP-302). With X off the Sentiment line reads, for example, "62% bullish in the news".

## Acceptance

- In demo mode, `node scripts/design_check.mjs 15` puts the text within 6 px of the mockup (30 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
