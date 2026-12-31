# 53 Get started, the welcome, and the picture while Pentad opens

Written by hand: ordered by the Owner on 30 December 2026; there is no mockup.

| | |
| --- | --- |
| Mockup | none; pictures of it are for the branch `claude/screens`, `53-start/` |
| Code | `apps/web/src/screens/start.tsx`, `apps/web/src/screens/welcome.tsx`, `apps/web/src/first-time.tsx`, `apps/web/src/splash.ts` and `apps/web/index.html` |
| Route | `/start` |
| Bottom bar tab lit | Today |
| Data | `GET /api/agents`, `GET /api/passkeys`, `GET /api/universe/waiting`, `GET /api/watchlist`, `GET /api/push/key` |
| Requirements | APP-256, APP-257 |

## Purpose

From the first sign-in to a Pentad that is ready for its first evening, without having to know where anything is.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Get started", the mode pill, "Sample data" on sample data | 12 Notifications |
| Set up | six steps with a tick for what is done, "1 of 2" for the passkeys, "Not known" for what could not be read; the next one has the lime number; a tap leads to where it is done | 02 Menu |
| Learn how it works | leads to Help and glossary | |
| Show the welcome | opens the three cards again | |

## The welcome

Three cards over the whole screen, each a picture made of the app's own parts, a title and one sentence: "Five agents do the research", "You decide",
"You can stop it at any time". "Next", "Skip" at any card, and at the last "Get started", which opens this screen. It comes by itself once on a phone,
over Today, on real data. After a sign-out it comes once more: a phone that was cleared is a new phone. It never comes over another screen, while trading is stopped, or while a passkey reset runs: those come first.

## The picture while Pentad opens

The mark and the name on the app's own background, 0.7 seconds from the start of the page, then it fades. The app loads and asks beneath it, so nothing
waits. Not on a reload, and not for somebody who comes from a message to a screen of its own. It stands still when the phone asks for less motion.

## Rules

- Nothing is changed here. Passkeys, the recovery code, messages and the list of names stay where they are done (APP-254).
- The recovery code is never shown here.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/start.test.tsx` holds all of it.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
