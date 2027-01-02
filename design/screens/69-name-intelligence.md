# 69 Stock intelligence

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intel-name.tsx`, `apps/web/src/components/intel-charts.tsx` |
| Route | `/intelligence/:symbol` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence/assets/:symbol` |
| Requirements | INT-031, INT-040, INT-060, INT-062, APP-302, APP-296 |

## Purpose

Everything the engine knows about one name, and what it rests on. The route stands last in the list, because the first address that fits is taken.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Intelligence, the mode, or "Sample data" in its place on sample data | 09 Asset detail |
| Identity | logo, name, ticker, "You own it" | 09 Asset detail |
| Overall reading | as on 68 | 68 |
| Report | the summary; then What changed, Bull case, Bear case, Key risks, Coming up and What it means for you, each opening and closing, and the rest with "5 more". Claude picks what stands there; code writes each statement (ADR-044). Each has its kind (Fact, Worked out, Opinion, Unconfirmed, Not known), opens to its source, and says how many there are when there is more than one | 13 Agents |
| Open now | risks and opportunities of this name, as on 72 | 72 |
| Readings | nine readings; each opens to its parts, how it moved in three days and the age of its evidence | 13 Agents |
| Over time | the overall reading and the news reading by day, on one axis with 0 in it | 20 Scorecard |
| Stories a day | bars, against what is usual for the name as a dashed line; a day of three times that stands out | 20 Scorecard |
| Benzinga, through Alpaca | articles in 24 hours and in 3 days, a usual day, the newest, the kinds of event in the headlines, and up to when they were read; "No AI reads them", with the rest behind its "i" | 73 |
| Insider trades | who, what and for how much; one that a plan had set says "Planned", and what counts for nothing is pale; opens the filing | 19 Order history |
| Company events | what happened, and the move after it beside the sector's | 19 Order history |
| Connected stocks | marked "Inferred", with why | 06 Watchlist |
| Newest | its rows of the feed | 68 |
| Earlier reports | each opens 75 | 19 Order history |
| Price and research | opens the stock page | 04 Position |
| Credits | who the figures are from, where a source asks for it (INT-012) | 29 Market movers |

The charts have one axis each. A day without a value is a gap. A finger, the arrow keys or a screen reader can read any day.

## States

- **Loading:** the blocks above as skeletons.
- **No report:** "No report yet.", or "No report: the AI analyst is off."
- **No reading:** "No reading" and why, in place of the figure.
- **Articles not known:** "No news stored yet.", or "No news stored since 26 Dec, 21:16." after a day without any. With less than three days of them "Since 27 Dec, 20:16" in place of "Articles, 3 days", "Not known" for the 24 hours, and "Not known yet" for the usual day until ten days are known. None of these is ever a 0.
- **Not there:** "Pentad does not cover this stock or coin."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds the reasons for missing readings, the sources of a statement, the charts in words, the gap in a line, the count of the articles in each of its states, and the marks "Inferred" and "Planned".
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
