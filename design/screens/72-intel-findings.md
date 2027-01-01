# 72 Risks and opportunities

Written by hand: this screen has no mockup (ADR-037). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/intel-findings.tsx` |
| Route | `/intelligence/findings`, or `/intelligence/findings?show=opportunities` |
| Bottom bar tab lit | Today |
| Data | `GET /api/intelligence/findings` |
| Requirements | INT-033, APP-298 |

## Purpose

What is open now, with what speaks against it, and what it means for what is held.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Intelligence, the title, the mode, "Sample data" on sample data | 14 Daily run |
| Tabs | Risks, Opportunities, Your holdings; the choice is still there on the way back | 12 Notifications |
| A risk or an opportunity | name, what changed, its level or its strength; opens to why it matters, triggers, what speaks against it, evidence, what ends it, and since when | 15 Proposals |
| Your holdings | each holding, the largest first, with its share of the portfolio and its newest rows | 03 Portfolio |
| Credits | who the figures are from, where a source asks for it (INT-012) | 29 Market movers |

## States

- **Loading:** the blocks above as skeletons.
- **Empty:** "No open risk.", "No open opportunity.", "You hold nothing."
- **Not known:** "Not known yet.", when no look succeeded in six hours, or when neither the broker nor a stored state tells what is held.
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/intelligence.test.tsx` holds the tabs, the address that names one, and what a finding opens to.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
