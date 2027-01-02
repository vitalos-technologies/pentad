# 13 Agents

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/13-agents.png` (390 x 845 px) |
| Working copy | `design/reference/screens/13-agents.html` |
| Route | `/agents` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/agents, POST /api/switch` |
| Requirements | APP-114, APP-115 |

## Purpose

Who does what, what the limits are, and the stop button.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Agents | the five, each marked AI or Code; each opens the place its work shows |
| Broker | Alpaca with a live connection check; Paper selected, Live locked; behind its "i" that live trading needs an approval after the trial |
| Risk limits | the limits in force, read-only |
| Device | Home screen install state; Proposal alerts toggle |
| Stop all trading | asks for confirmation, then sets the kill switch |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Pentad
- Paper mode
- Agents
- Daily at 21:15 UK · After US close
- Sample data
- Fundamentals
- Earnings, analyst changes and news
- AI
- Sentiment
- X posts, bull and bear cases
- Technicals
- Price vs rising 200-day average
- Code
- Portfolio manager
- Buy, hold or sell with position size
- Risk gate
- Caps, stops and kill switch
- Broker
- Alpaca
- US stocks & crypto
- Connected
- Paper
- Live locked
- Live trading needs your approval after the paper trial.
- Risk limits
- Maximum position
- 10%
- Daily loss limit
- 2%
- X data budget
- $2/day
- Home screen
- Installed
- Proposal alerts
- Stop all trading

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Daily at 21:15 UK · After US close / Sample data" | 14 Daily run |
| "Fundamentals / Earnings, analyst changes and news" | 07 Market news |
| "Sentiment / X posts, bull and bear cases" | 14 Daily run |
| "Technicals / Price vs rising 200-day average" | 10 Advanced chart |
| "Portfolio manager / Buy, hold or sell with position size" | 15 Proposals |
| "Risk gate / Caps, stops and kill switch" | 16 Risk review |
| "Alpaca / Connected / US stocks & crypto" | 03 Portfolio |
| "Proposal alerts" | 12 Notifications |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** Broker not connected: "Not connected" in coral with the reason and a retry. Switch on: the button reads "Trading is stopped" and a card above has "Resume trading".
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

What each agent reads stands behind the "i" beside the title (ADR-029). With X off: Sentiment "reads the news and weighs what speaks for and against" and the third limit row reads "AI budget" with the daily cap (APP-014).

## Acceptance

- In demo mode, `node scripts/design_check.mjs 13` puts the text within 6 px of the mockup (28 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
