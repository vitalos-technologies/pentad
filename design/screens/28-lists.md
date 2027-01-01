# 28 Saved watchlists

Written by hand: this screen has no mockup (ADR-026).

| | |
| --- | --- |
| Route | `/lists` |
| Bottom bar tab lit | Today |
| Opened from | Watchlist, the menu |
| Data | `GET /api/lists`; `POST /api/lists`, `PUT` and `DELETE /api/lists/:id` |
| Requirements | APP-228, APP-254 |

## Purpose

The Owner's own groups of names, to look at. A list changes no pin, no holding, no alert, and nothing about what is researched or may be bought: only
this screen and its routes read them, and a test holds that.

## Blocks, top to bottom

**All lists**

| Block | Shows and does |
| --- | --- |
| Line | "Only a way of looking"; its "i" says what a list does not change (ADR-029) |
| Rows | name, how many names and which; a tap opens the list here |
| New list | primary button; gone at 20 lists |

**One list** ("Saved list" or "New list"; the top line leads back to all lists, and while something is changed "Go back without saving" says what that means)

| Block | Shows and does |
| --- | --- |
| Name of the list | 40 characters at most, plain text. It goes in the body of the change, never in an address or a log |
| Names | logo, ticker, company, "held"; a tap opens the name while nothing is unsaved; the cross takes it off |
| Add a stock or coin | the shared `ListSearch` (`design/components.md`), up to 50 |
| Save list | with "Not saved yet." above it, while something is changed |
| Take to Watchlist | hands the first five names to Watchlist as a change that is not saved yet: pins are saved there and nowhere else |
| Remove list | asks once more, and says that the record of the list stays |

The Worker refuses a change of a list that was changed or removed elsewhere since it was opened. Every version stays in the database
(`docs/46-database.md`); the screen shows the newest.

## States

- **Loading, error, offline:** as on every screen (`design/states.md`); without a connection lists can be read and not saved.
- **Empty:** "No lists yet."
