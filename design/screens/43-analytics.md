# 43 Performance breakdown

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `43-analytics/` |
| Code | `apps/web/src/screens/performance.tsx` |
| Route | `/analytics` |
| Bottom bar tab lit | Scorecard |
| Data | `GET /api/performance?range=30\|90\|all` |
| Requirements | APP-243, APP-251 |

## Purpose

How often calls and checks were right, and what the trades earned: two things that are never mixed.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Scorecard, "Performance breakdown" (small title), "Paper mode", "Sample data" on sample data | 20 Scorecard |
| Range | 30 days, 90 days, All; the same choice as on Scorecard | 20 Scorecard |
| How often it was right | by check, calls by name, calls by sector: how many of how many | 20 Scorecard |
| What the trades earned | gain and number of sales, by name and by sector | 20 Scorecard |

## Rules

- With fewer than 10 cases there is only the count, no percentage, and no rank. That, what "right" means and what the gains leave out stand behind an "i" each.
- An order that was filled in parts is one sale.
- Names whose gain can't be explained are left out, and named.

## States

- **Loading, error, offline, signed out:** as on every screen (`design/states.md`).
- **No two closes yet:** "Starts with the second US close."
- **Another range:** the loading blocks stand under the choice until its own figures are here; those of the range before never stand under it.
- **Left out:** "Left out: LUMA" (i) "The number you hold doesn't fit Pentad's records, so its gain can't be worked out."

## Acceptance

- `apps/web/test/money.test.tsx` holds what it says and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
