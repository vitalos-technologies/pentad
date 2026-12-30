# 23 Manage shortcuts

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `23-shortcuts/` |
| Code | `apps/web/src/screens/shortcuts.tsx`; what is kept, `apps/web/src/shortcuts.ts` |
| Route | `/shortcuts` |
| Bottom bar tab lit | Today |
| Data | none: it asks the Worker nothing, and is kept on this phone only |
| Requirements | APP-223 |

## Purpose

Up to five screens at the top of the menu, in the Owner's order.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Header | back to Menu, "Manage shortcuts", "Paper mode" |
| A line | "Pinned screens stand at the top of the menu, on this phone only." |
| Pinned | "3 of 5", and each pinned screen with up, down and unpin |
| The groups of the menu | every other screen with "Pin" |

A change counts at once; there is nothing to save. In the menu the pinned ones stand first, under "Shortcuts", and in their own group as before.

## Rules

- A sixth asks which one goes: "All 5 places are taken. Choose the one Portfolio replaces.", with "Swap" at each and "Cancel". Nothing changes until then.
- The names pinned on Today are something else (Watchlist). Pinning a screen changes nothing there, and nothing about research.
- "Go to “Stop all trading”" can't be pinned: it is always in the menu. The four tabs can't either: they are below every screen.
- A phone that refuses to store them remembers them until the app is closed. What is forgotten at sign-out (APP-245) does not come back.

## States

- **Nothing pinned:** "Nothing pinned yet."
- It has no loading, error or signed-out state, and works offline.

## Acceptance

- `apps/web/test/shortcuts.test.tsx` holds the order, the sixth, what is kept and what is not.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
