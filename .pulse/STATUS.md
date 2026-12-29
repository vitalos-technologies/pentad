---
pulse: status/1
project: pentad
name: Pentad
repo: vitalos-technologies/pentad
visibility: public
stage: Planning
health: green
progress: 5
health_reason: Build pack written and checked. Nothing is deployed and no account has been created yet.
updated: 2026-12-29
updated_by: pack author (claude.ai chat, 29 Dec 2026)
---

# Pentad: status

## Summary

Pentad is a one-owner trading app: five agents research all the major US stocks, US-listed global companies and coins
each evening, propose trades, and the Owner approves each one on his phone. Paper money first. The build pack (plan,
specs, the Owner's design and a working copy of it, the rules as tested code, gates) is written. The build has not
started.

## Now

- Waiting for day 0 (`KICKOFF.md`): an Alpaca paper key, a Cloudflare token, an Anthropic key, three free keys.

## Next

- Phase 0, Foundations: workspaces, CI under 5 minutes, the Worker and D1 behind Access, the Today screen on the
  Owner's phone from the mockup's sample data.
- Phase 1, Data: the universe and every source flowing inside its allowance.

## Needs Temitope

- Sign up at Alpaca and create a paper API key.
- Create a Cloudflare API token for this project, and an Anthropic API key with a monthly limit.
- Free keys for Finnhub, FRED and CoinGecko.

## Blockers

- None. Phase 0 runs on fakes until the keys are in.

## Links

- Plan: `docs/00-plan.md`
- Phases and gates: `docs/50-phases.md`
- Design: `design/README.md`
