# 16 Risk review

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/16-risk-review.png` (390 x 703 px) |
| Working copy | `design/reference/screens/16-risk-review.html` |
| Route | `/proposals/:id/risk` |
| Bottom bar tab lit | Proposals |
| Data | `GET /api/proposals/:id` |
| Requirements | APP-119 |

## Purpose

Why a proposal was blocked, in numbers.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Proposal card | what was proposed and when; the Blocked tag |
| Block reason | a title for the failed check; the proposed value in coral against the limit; a bar with the limit marked; behind its "i" a sentence built by code |
| Risk checks | all five with pass or fail |
| Statement | agents cannot override the limit; no order was sent |
| View risk limits | opens Agents |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Proposals
- Paper mode
- Risk review
- Sample data
- Buy ORBT
- 21 Dec · Orbit · Crypto
- Blocked
- Position too large
- 12%
- Proposed weight
- 10%
- Position limit
- This purchase would exceed the limit by 2 percentage points.
- Risk checks
- 4 of 5 passed
- Failed
- Stop-loss attached
- −8%
- New trades
- 1 of 3
- Daily loss
- 0.4% of 2%
- Kill switch
- Off
- Agents cannot override the limit.
- No order was sent.
- View risk limits

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Risk checks / 4 of 5 passed / Failed" | 13 Agents |
| "View risk limits" | 13 Agents |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** Not applicable: the screen exists only for a blocked proposal.
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Titles by failed check: Position too large; No stop-loss; Daily trade limit reached; Daily loss limit reached; Trading is stopped.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 16` puts the text within 6 px of the mockup (21 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
