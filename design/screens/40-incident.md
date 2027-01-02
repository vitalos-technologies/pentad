# 40 Incident

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `40-incident/` |
| Code | `apps/web/src/screens/incident.tsx`, `apps/web/src/incidents.ts`; `services/worker/src/routes/incident.ts` |
| Route | `/incidents/:id` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/incidents/:id` |
| Requirements | APP-240, APP-255 |

## Purpose

One safety incident: what set it off, what it touches, what Pentad did, when it was seen and when it was over.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Notifications, "Incident", "Paper mode", "Sample data" on sample data | 03 Portfolio |
| First line | what it is called, and whether it is over | 13 Agents |
| What happened | "Set off by", "It touches", "Seen" and "Over", as two times | 13 Agents |
| What Pentad did | each step with its time; one about an order opens the order | 13 Agents |
| Link | the screen where it can be seen to: Agents, Risk dashboard, Position protection, Reconciliation or Notifications | 03 Portfolio |

## Rules

- It is for reading. It ends nothing, and neither the switch nor the risk gate asks the record.
- When one is over is written by code alone (`services/worker/src/broker/incidents.ts`).
- Every word comes from a closed list. A stored note or a word of the broker's is never shown; a kind that isn't known is "Another safety event" with its time.

## States

- **Ready:** over, with both times.
- **Open:** "It is not over.", "Over: Not yet".
- **Before the record:** the notice's kind and time, and that its end is not known.
- **Not there:** "There is no such incident."
- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `services/worker/test/incident.test.ts` and `services/worker/test/broker/incidents.test.ts` hold the times and the steps on the fake broker.
- `apps/web/test/incident.test.tsx` holds the words; `apps/web/test/new-screens.browser.mjs` opens it at phone size.
