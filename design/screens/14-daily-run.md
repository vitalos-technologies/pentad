# 14 Daily run

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/14-daily-run.png` (390 x 703 px) |
| Working copy | `design/reference/screens/14-daily-run.html` |
| Route | `/runs/latest` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/runs/latest` |
| Requirements | APP-116 |

## Purpose

What the last run did, step by step.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Run card | state with its icon, date and window in UK time; assets researched, duration, proposals |
| Run timeline | the five agents in order with what each did and when it finished |
| Result | the proposals made, or "No trade today" with the reason; opens Proposals |
| Next run | when the next run starts |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Agents
- Paper mode
- Daily run
- Sample data
- Run complete
- 28 Dec · 21:15–21:42 UK
- 5/5
- Assets
- 27 min
- Duration
- Proposal
- Run timeline
- Fundamentals
- Earnings and news reviewed
- 21:19
- Sentiment
- Bull and bear cases compared
- 21:27
- Technicals
- Price trends checked
- 21:30
- Portfolio manager
- Selected NOVA for review
- 21:39
- Risk gate
- All five checks passed
- 21:42
- Result
- Buy NOVA
- 4% of portfolio · Awaiting approval
- Next run
- Tomorrow, 21:15 UK

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Fundamentals / Earnings and news reviewed" | 07 Market news |
| "Technicals / 21:30 / Price trends checked" | 10 Advanced chart |
| "Portfolio manager / 21:39 / Selected NOVA for review" | 15 Proposals |
| "Risk gate / 21:42 / All five checks passed" | 13 Agents |
| "Buy NOVA / 4% of portfolio · Awaiting approval" | 15 Proposals |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** Before the first run: "The first run is tonight at 21:15 UK." A degraded run says the worst that was missing under the timeline, and how much more there was; the rest stands behind the "i". What waits for the Owner (a safety message that reached no phone, no key for the AI) is always in sight.
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Counts follow the universe: "150/150". On a US holiday it says "US market closed: coins only". What a step did stands behind the "i" of the timeline, and in its row only when it didn't go as it should.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 14` puts the text within 6 px of the mockup (28 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
