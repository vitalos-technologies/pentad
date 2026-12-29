# Pentad

Five agents, all the major names, one owner. Every evening Pentad researches 150 stocks and coins, proposes trades,
and waits for the Owner's tap. Paper money first; a locked journal and a scorecard decide the rest.

This repository starts as a **build pack**: the plan, the specs, the Owner's design, a working copy of that design, the
rules as tested code, and the harness that lets Claude Code build the rest phase by phase.

## Start here

| If you are | Read |
| --- | --- |
| The Owner | `KICKOFF.md`, then `docs/00-plan.md` |
| The build agent | `CLAUDE.md`, then `docs/50-phases.md` and `COMPLETION.md` |
| Looking at the design | open `design/reference/index.html` in a browser: built copy on the left, the mockup on the right |

## What is in the pack

| Path | What |
| --- | --- |
| `docs/00-plan.md` | the plan and technical design record |
| the numbered specs in `docs/` | product, architecture, engine, agents, risk gate, journal, data, broker, database, API, phases, evaluation, budgets, alerts, ops, runbook, security, compliance, testing |
| `docs/99-open-questions.md` | every assumption and every question for the Owner, with the default in force |
| `docs/98-pack-review.md` | the pack's own critique: what was checked, what was changed, what is still open |
| `docs/adr/` | twelve decisions that should not be reopened by accident |
| `design/mockups/` | the Owner's 20 screens (source of truth) with measured text positions and the tap map |
| `design/tokens.json`, `design/reference/` | measured tokens and a working HTML and CSS copy of all 20 screens |
| `design/screens/` | one spec per screen: copy, data, taps, states, acceptance checks |
| `packages/core/` | the rules as code, with tests that reproduce the mockup's numbers |
| `packages/db/migrations/` | the schema, with the journal's immutability triggers |
| `packages/shared/fixtures/demo.json` | the mockup's sample data, used by demo mode and the reference |
| `gates/` | one gate per phase; thresholds the build agent may not lower |
| `COMPLETION.md` | one line per requirement, generated from the specs |

## Checks you can run now (Node 22, no install)

```
make pack-check     # the pack's consistency: ids, links, screens, gates
make test-core      # the rules reproduce the mockup's figures
make schema-check   # the migration applies; journal tables reject UPDATE and DELETE
make lint-copy      # no banned words in copy
make lint-secrets   # no key-shaped strings in the tree
make design-build   # rebuild design/reference from tokens and the fixture
```

## Status

Pack version 1.0, 29 December 2026. Nothing is deployed. No account, key or repository was created in making this pack.
