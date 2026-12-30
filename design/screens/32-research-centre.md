# 32 Research centre

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/research-centre.tsx` |
| Route | `/research`, or `/research?run=<id>` for one evening |
| Bottom bar tab lit | Agents |
| Data | `GET /api/research?run=` |
| Requirements | APP-232 |

## Purpose

What an evening found, name by name: every name it was due to research, its three checks, what changed and what was missing.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Research centre", the mode, "Sample data" on sample data | 14 Daily run |
| Run card | how the run stands, its day and when it finished; how many names were due, done and pinned, as three figures | 14 Daily run |
| Lines | a practice evening; coins only; Sentiment not used; "Changes are since 27 Dec.", with ", an evening that wasn't whole" when it wasn't | 14 Daily run |
| Chips | All, Changed, Missing; the choice is still there on the way back | 12 Notifications |
| Pinned, Held, Other names | each group with its count; a row has the name, the signs of its checks, its call, and a line for each change and for what is missing with the reason, checks with the same reason together | 01 Today, watchlist |
| Daily run | opens the run | 04 Position |

A row opens the Agent report of that evening. A name without any verdict has no report, so its row opens nothing.

Each check is compared with the last evening on which it had something to judge, at most 14 days back: a missing price is not a change of mind, and does not hide one. When that
isn't the evening before, the line names it: "Fundamentals: was positive on 28 Dec, now negative."

Daily run leads here with "Every name of this run", below what its mockup shows, once the run is complete or incomplete.

## States

- **Loading:** the blocks above as skeletons.
- **Empty:** "No evening has finished yet. The next run is tonight at 21:15 UK." Changed: "No check changed.", or "There is no earlier evening to compare with." Missing: "Nothing was missing."
- **Not there:** "There is no such evening, or it has not finished."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/research.test.tsx` holds the three figures, the groups, the chips, the reasons and where a row leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
