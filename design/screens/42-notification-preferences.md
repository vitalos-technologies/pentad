# 42 Notification preferences

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `42-notification-preferences/` |
| Code | `apps/web/src/screens/notice-settings.tsx`; the Worker's `routes/notice-settings.ts`, `storage/notice-groups.ts` (the closed list) and `storage/push.ts` (what goes out) |
| Route | `/notification-settings` |
| Bottom bar tab lit | Today |
| Data | `GET` and `PUT /api/notification-settings` |
| Requirements | APP-242; ALR-009 stands above it |

## Purpose

Which messages may wait, and when. Nothing about safety is among them.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Proposal alerts | the switch of Agents, from the same code, with "Not on this phone" and "Turn on here"; under it in amber "No device gets them yet" or "The first three stay off with it" (i) |
| What may wait | a switch each: Proposals, The evening run, List of stocks, Price alerts, Reminders. (i) what each tells, and that one turned off stands in the app only |
| At night | "Quiet hours", a switch, and from and until in half hours, UK time; it begins with 22:00 until 07:00. Until the Owner has chosen: "Until you choose, only Intelligence is quiet: 22:30 to 07:00 UK." |
| Always sent | "Safety, faults and passkeys." (i) the kinds about safety, in words, without a switch; under them a filled order, which is never held back but goes out only while "Proposal alerts" is on |
| Devices | as at the end of Notifications, each with its Remove; absent while there is none |

## Rules

- The list of what may wait is in the code. A kind that is not on it, a new one too, goes out at any hour, whatever is set here.
- "A new list of names is in use" is not on it: it asks "Not you?". Nor are a big move and a name that ended: both can be about a holding. Neither is a filled order, nor a stop-loss that sold.
- A switch moves when the Worker has kept the change, not at the tap.
- Nothing reads as on that reaches no phone: with "Proposal alerts" off, or without a device, those switches are off and can't be moved.
- What waited in the quiet hours comes when they end, if it was not read in the app meanwhile. It says from when it is: "From 22:10 UK." Settings that can't be read silence nothing: then everything goes out at once. What is a day old is not sent any more.
- The quiet hours are one set, in `intel_quiet_hours`: Settings shows the same ones under the alerts of Intelligence, and a change on either is a change of both. What Intelligence tells in them stands in the app only and does not come afterwards, unless it is critical for a name that is held (docs/62, section 5). Until something is chosen only Intelligence is quiet, 22:30 to 07:00, so that no proposal of the evening is held back by a default.
- What Intelligence tells follows "Proposal alerts" and has switches of its own on Settings (docs/62, section 5).
- Every change is in the journal, with what was set.

## States

- **Loading, error, signed out, offline:** as on every screen; offline nothing can be changed.

## Acceptance

- `services/worker/test/notice-settings.test.ts` holds that nothing about safety can be muted or held back, the closed list, and the hours on the UK's clock.
- `apps/web/test/notice-settings.test.tsx` holds what each switch says and when it moves.
