---
pulse: status/1
project: pentad
name: Pentad
repo: vitalos-technologies/pentad
visibility: public
stage: In build
health: green
progress: 12
health_reason: Phase 0 is built and tested on fakes. Nothing is deployed until the keys are in.
updated: 2026-12-29
updated_by: Phase 0 build session (Claude Code, cloud)
---

# Pentad: status

## Summary

Pentad is a one-owner trading app: five agents research all the major US stocks, US-listed global companies and coins
each evening, propose trades, and the Owner approves each one on his phone. Paper money first. Phase 0 (Foundations) is
built on fakes: the Worker that refuses everyone but the Owner, the app shell and the Today screen matching the mockup,
CI and the deploy. It waits for keys before anything is live.

## Now

- Phase 0 is in review: https://github.com/vitalos-technologies/pentad/pull/4

## Next

- Merge Phase 0, add the keys, run the `provision` workflow, deploy, and put the app on the Owner's phone.
- Phase 1, Data: the universe and every source flowing inside its allowance.

## Needs Temitope

- Sign up at Alpaca and create a paper API key.
- Turn on Cloudflare Zero Trust (free) and create the API token listed in `KICKOFF.md`; create an Anthropic API key with
  a monthly limit.
- Then run the `provision` workflow once (GitHub, Actions).
- Free keys for Finnhub, FRED and CoinGecko.

## Blockers

- The care kit (review bot and weekly care) is not installed: the build session has no access to it.
- The deployed checks of the Phase 0 gate wait for the keys.

## Links

- Plan: `docs/00-plan.md`
- Phases and gates: `docs/50-phases.md`
- Design: `design/README.md`
