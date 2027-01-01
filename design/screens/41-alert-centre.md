# 41 Alert centre

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are for the branch `claude/screens`, `41-alert-centre/` |
| Code | `apps/web/src/screens/alert-centre.tsx` |
| Route | `/alerts` |
| Bottom bar tab lit | Today |
| Data | `GET /api/alerts/all` |
| Requirements | APP-241 |

## Purpose

Every price alert in one place: its price, how it stands and when it last went off.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Alert centre", "Paper mode", "Sample data" on sample data | 12 Notifications |
| Set | how many of how many at most; each with its price, its state, when it last went off if it has, how often it tells and where, and the price at the last look; a tap opens Price alert of the name | 11 Price alert |
| Over | those that went off once, and those whose share has split; absent when there are none |  |
| New alert | asks for the name in a field that finds it on the phone; the name leads to its Price alert | 19 Order history |

## Rules

- An alert is set and removed on 11 Price alert, not here. "Price alerts" in the menu opens this screen, and there is no second row for it.
- "Past its price" waits (i) until the price has been back and crosses once more.
- A name that has left the list says so, and that its alert still tells.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).
- **Empty:** "No price alert is set.", with "New alert".

## Acceptance

- `apps/web/test/later.test.tsx` holds what it says and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
