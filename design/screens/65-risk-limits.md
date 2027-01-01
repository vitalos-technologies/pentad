# 65 Risk limits

Written by hand: ordered by the Owner on 31 December 2026; there is no mockup.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/risk-limits.tsx` |
| Route | `/settings/limits` |
| Bottom bar tab lit | Today |
| Data | `GET /api/agents` |
| Requirements | APP-289 |

## Purpose

The three limits the Owner may change, and what a change does (ADR-033).

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Settings, "Risk limits", the mode pill, "Sample data" on sample data | 12 Notifications |
| A card for each limit | its name with a word on what it does, the value, a slider with its two ends, and the value of now once it differs | 11 Price alert |
| Save | asks once more, with what changes from what to what and that the practice evenings start again | 13 Agents |

On real data the three stand there as a list without a change until the Worker can take one.
