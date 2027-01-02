# 68 Intelligence

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intelligence.tsx` |
| Route | `/intelligence` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence`, `GET /api/intelligence/feed?before=` |
| Requirements | INT-012, INT-031, INT-060, APP-301 |

## Purpose

What the engine knows now, the market first. Every other screen of the engine is one tap from here.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, the title, the mode, "Sample data" on sample data | 14 Daily run |
| The engine | one line: how many sources work and when it last ran; opens Sources | 01 Today |
| Places | Sectors, Crypto, Risks, Scorecard, Alerts, side by side | 01 Today |
| Overall reading | figure, direction, a scale from bad to good, how many names have a reading, age of the newest evidence, time | 09 Asset detail |
| Readings | the market's readings as a list; each opens to its parts | 13 Agents |
| Today's brief | what Claude picked of the market and code wrote (ADR-044): its summary, and with "More" its parts | 13 Agents |
| Changed most | names whose overall reading moved most, each with what changed | 06 Watchlist |
| Risks, Opportunities | three each, then "All" | 12 Notifications |
| Sectors | a strip that scrolls sideways | 07 Market news |
| Days ahead | economic days, with the figure before; "Calendar" opens 08 | 08 Calendar |
| Feed | newest first by day, a page at a time with "Show older" | 12 Notifications |
| Credits | who the figures are from, where a source asks for it (INT-012) | 29 Market movers |

The word for a missing reading is "No reading", with the reason beside it. It is never 0 and never "Neutral".

## States

- **Loading:** the blocks above as skeletons.
- **Engine off:** "Off. Nothing is being read." The reading says "No reading" and why.
- **No source answers:** "No source answers." with a coral dot, when none gave a good answer in seven days. One that is switched off counts among those that don't work.
- **Nothing found:** "No open risk.", "No open opportunity.", "Nothing yet." Blocks that have nothing are left out.
- **Nobody has looked:** "Not known yet." in place of the first two, when no look succeeded in six hours.
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds the brief, the three findings and the way to all, the pages of the feed and the engine's state.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
