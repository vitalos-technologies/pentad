# 33 Agent report

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/agent-report.tsx` |
| Route | `/research/:runId/:symbol`; `latest` is the newest finished evening that looked at the name |
| Bottom bar tab lit | Agents |
| Data | `GET /api/research/:symbol?run=` |
| Requirements | APP-233 |

## Purpose

One name in one evening, as it was stored then: what each agent had, what it said, and what the manager made of it.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Research centre, "Agent report", the mode, "Sample data" on sample data | 14 Daily run |
| Name | logo, name, ticker, the day of the evening, the manager's call | 09 Asset detail |
| The three checks | which are positive, neutral, negative or without a verdict; "They disagree" when one is positive and one negative | 04 Position, details |
| Fundamentals, Sentiment | the verdict and its reason; what it rests on, then what else was in front of it, each with its period, source and day; what was not there | 09 Asset detail, Research |
| Technicals | the verdict, the distance from the 200-day average, that average, the weeks it has risen | 09 Asset detail, Research |
| Portfolio manager | the reason of its call, and the weight if it gave one | 09 Asset detail, Research |
| Links | the name today (09), Daily run (14) | 04 Position |

## Rules

- A headline and the name of a source are a stranger's words: plain text, never markup and never a link.
- A verdict from an earlier day says so: "From 23 Dec, with what it had on that day."
- What is not known is said: "Not there: Free cash flow.", "It made no call on this stock or coin." What is not stored is said once at the foot: "Not everything is stored" (i) what.

## Where it is opened

From a row of Research centre, and from Asset detail and Position with "Agent report", below what their mockups show, when there is research on the name.

## States

- **Loading:** the blocks above as skeletons.
- **Not there:** "There is no report on it from that evening."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/research.test.tsx` holds what each verdict rests on, the day of an earlier one, and that a headline stays plain text.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
