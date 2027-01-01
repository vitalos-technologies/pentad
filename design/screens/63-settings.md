# 63 Settings

Written by hand: ordered by the Owner on 31 December 2026; there is no mockup.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/settings.tsx`, `apps/web/src/components/phone.tsx` |
| Route | `/settings` |
| Bottom bar tab lit | Today |
| Data | `GET /api/agents` |
| Requirements | APP-286, APP-293 |

## Purpose

One place for what can be set. Before it, the switches stood on Agents and the rest was spread over the menu.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "Settings", the mode pill, "Sample data" on sample data | 12 Notifications |
| This phone | whether Pentad is on the home screen, the switch for proposal alerts (the same as on Agents), the switch for hidden amounts (the same as the eye on Today) | 13 Agents |
| Messages | leads to Notifications with its devices, and to the Alert centre | 02 Menu |
| Trading | leads to Alpaca on Agents, to Risk limits with the three figures, and to "Stop all trading" | 02 Menu |
| Security | leads to the passkeys and the recovery code on Agents | 02 Menu |
| Help and Learn | leads to Get started, to Help and glossary and to Learn; the switch for Learn's reminders | 02 Menu |
| Sign out | the same row and the same question as in the menu | menu drawer |

## Rules

- What is dangerous is still done where it was: stopping, passkeys and the recovery code are not repeated here.
- The later screens for notifications, the account, security and display (42, 44, 45, 46) are led to from here once they are in the app.
