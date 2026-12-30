# 48 AI usage and costs

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/ai-usage.tsx` |
| Route | `/costs` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/ai-usage` |
| Requirements | APP-248, APP-213 |

## Purpose

What the AI cost by Pentad's own count, by day, agent and run, beside the daily limit.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, "AI usage and costs", the mode, "Sample data" on sample data | 14 Daily run |
| This month | the sum so far, since which day and on how many days something was counted | 04 Position |
| Today | what was counted today, a bar of it against the limit, and the limit, called a limit | 06 Watchlist, daily card |
| Last 30 days | each day with its sum, its calls and what each agent cost; a day opens its run, and with more than one part each part has a row | 01 Today, watchlist |
| Line | "This is Pentad's own count. Anthropic's bill may differ, and a day without a count is not a day without cost." | 19 Order history |
| Limits | opens Agents, where the limits are | 04 Position |

Amounts have four decimals, because a call costs a fraction of a cent. Less than half of the last one is "Under $0.0001".

## States

- **Loading:** the blocks above as skeletons.
- **Empty:** "—" and "Nothing has been counted this month."; today "Nothing counted". Days one after the other without a count stand in one row: "29 Nov to 23 Dec", "Nothing counted".
- **A cost that never came:** "The cost of 2 calls never came: counted at the most it could be."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/costs.test.tsx` holds the sums, the parts, the days without a count and that the limit is never shown as spent.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
