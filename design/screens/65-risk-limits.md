# 65 Risk limits

Written by hand: ordered by the Owner on 31 December 2026; there is no mockup.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/risk-limits.tsx` |
| Route | `/settings/limits` |
| Bottom bar tab lit | Today |
| Data | `GET /api/limits` |
| Requirements | APP-289 |

## Purpose

The three limits the Owner may change, and what a change does (ADR-033).

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Settings, "Risk limits", the mode pill, "Sample data" on sample data | 12 Notifications |
| A card for each limit | its name with a word on what it does, the value, a slider with its two ends, and the value in force once it differs ("Now: 10%"); a raise that waits is told behind the ⓘ | 11 Price alert |
| Save | asks once more, with what changes from what to what and that it isn't in force yet, a lower one neither. A raise asks for the passkey | 13 Agents |
| Foot | "Counts after the ten practice evenings." With an AI budget above $6 also "AI budget: also waits for the monthly stop." | 12 Notifications |

While trading or buying is stopped a raise can't be saved, and the button says why. Lowering always can.
