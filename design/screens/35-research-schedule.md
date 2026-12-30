# 35 Research schedule

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are for the branch `claude/screens`, `35-research-schedule/` |
| Code | `apps/web/src/screens/research-schedule.tsx` |
| Route | `/schedule` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/schedule` |
| Requirements | APP-235 |

## Purpose

When the next runs are, what they cover, and what was missed.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Research schedule", "Paper mode", "Sample data" on sample data | 14 Daily run |
| Next runs | seven days: the day, shares and coins or coins only and why, the UK time | 08 Calendar |
| Last complete run | its day and time; a tap opens it | 14 Daily run |
| Missed or late | days of the last 14 whose run was not whole, and how; a tap opens the run if there was one |  |
| New York is closed | the next weekdays, their names, and up to when the exchange has published them |  |
| Daily run | leads to 14 |  |

## Rules

- Read only: no run is started or moved from here.
- A day the exchange has not published is "not known yet", never guessed.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).
- **No list of names yet:** "There is no list of names yet, so no run was due.", never "None."
- **No whole run yet:** "No run has been complete yet."
- **A run that is still going:** "Late: the run has not finished yet" until the next evening is due, then "The run did not finish".
- **A day the exchange has not published:** "Not known yet whether New York is open".

## Acceptance

- `apps/web/test/later.test.tsx` holds what it says and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
