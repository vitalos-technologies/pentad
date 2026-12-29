# What a review looks for

The standard for every code review here: the automatic one on each pull request, one session checking another's work,
and `/code-review`. `CLAUDE.md` section 5 has the rules themselves; this page says which breaches count and how to
report them.

## Report

Real defects only, each with the input or state that breaks it:

- **Money and orders:** any path to the broker that skips the risk gate, the Owner's confirm or the idempotency key; a
  retry that could send twice; an order above its maximum cost; floating-point money; a limit compared on a rounded
  number; live anything before Phase 10.
- **The agents:** a figure, ticker or date in agent text that is not on its fact sheet; raw provider text reaching the
  manager; agent text rendered as markup; a prompt built from provider text; a validator failure that is patched
  instead of dropped.
- **The journal:** an UPDATE or DELETE on a journal table; a status stored as a changed cell instead of an event; a
  grade or rule changed after the fact.
- **The trial:** a changed rule in `packages/core`, the validators or the grading that could change a call, an order or a grade,
  without a higher `RULES.version` and its reason in `services/worker/src/run/settings.ts`.
- **Time:** data read without `as_of`; a replay that can see the future; a time compared in the wrong zone (the
  product's day is London's; US sessions come from Alpaca's calendar).
- **Security:** a secret in code, a log, a report, an issue or a response; a route that works without Access; user or
  provider content rendered or fetched unsafely.
- **Budgets:** a provider or model call that bypasses the budgeter; a payload over 8 MB parsed in the Worker; a test
  that calls a real service.
- **Words the Owner reads:** a banned word; copy that claims what the code does not do (X when X is off; "Connected"
  without a fresh check); paper wording in live mode or the reverse; sample data not labelled.
- **Design:** a screen that departs from its mockup without a note in `design/README.md`; a colour or size not from the
  tokens.
- **Tests:** one that would not catch the bug the change fixes, or that depends on the clock, the zone, test order or
  the network.
- **Migrations:** an edited migration; one the previous code cannot run beside.

Not style, naming, praise or a retelling of the diff. A finding you cannot give a failing case for is a question, not a
finding.

## Severity

- **P1**, must be fixed before the merge: wrong money, a possible wrong order, lost or altered journal data, a security
  gap, a broken rule above.
- **P2**, should be fixed: real, but limited in reach.

## Not reviewed

Made by a tool, checked by its own test, or for reference only: lockfiles, `COMPLETION.md`, `design/tokens.css`,
`design/reference/screens/**`, `design/mockups/**`, `docs/reports/**`, `.pulse/**`, `**/*.svg`, `fixtures/**` recorded
payloads.
