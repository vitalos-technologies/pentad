# 49 Audit trail

Written by hand: this screen has no mockup (ADR-026). It is a list of rows by day (`design/components.md`).

| | |
| --- | --- |
| Route | `/audit` |
| Bottom bar tab lit | Agents |
| Opened from | the menu |
| Data | `GET /api/audit?filter=&before=` |
| Requirements | APP-249, APP-253, APP-255 |

## Purpose

What the Owner did in Pentad, and what Pentad changed by itself. It shows and does nothing.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Filter | All, Trading, Security, Settings, By Pentad |
| Rows by day | a tile, one fixed sentence, the time; a tap opens the thing it is about, where there is one |
| Show older | the next 40 |

Each kind of record has its sentence in `apps/web/src/screens/audit.tsx` and its few fields in `packages/shared/schemas/audit.ts`: a name, buy or sell, the
order that came of it, a kind of device or a passkey's name, why Pentad stopped, an alert's target, how many names a list brought and took. No stored note, no reason in somebody's
words, no id of a passkey or a device, no code. A kind that isn't known is "Another event" with its time, and leads nowhere. A record of this kind stands under
no filter but All.

What orders and fills became is not here: Order history has them.

## States

- **Loading, error, offline:** as on every screen (`design/states.md`).
- **Empty:** "Nothing yet. What you do in Pentad, and what it changes by itself, is listed here."; under a filter "Nothing of this kind yet."
