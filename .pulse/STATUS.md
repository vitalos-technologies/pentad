---
pulse: status/1
project: pentad
name: Pentad
repo: vitalos-technologies/pentad
visibility: public
stage: In build
health: green
progress: 36
health_reason: Live since 29 Dec 2026 behind the sign-in, on sample data. Paper mode, no broker connected.
updated: 2026-12-29
updated_by: pentad-02, the Planner (Claude Code, cloud)
---

# Pentad: status

## Summary

Pentad is a one-owner trading app: five agents research all the major US stocks, US-listed global companies and coins
each evening, propose trades, and the Owner approves each one on their phone. Paper money first. The app is live at its own
address behind the Owner's sign-in, on sample data, with a stand-in for the broker. Phases 1 to 6 are being built beside it.

## Now

- The list of names without Finnhub and CoinGecko, and the practice evenings on a pretend account: both in review.
- The reset of the passkeys, the real Scorecard, the weekly report.

## Next

- The Owner's yes to live data, then ten practice evenings on real prices and news, without orders.
- The Phase 4 report on those evenings: the Owner decides whether the paper account is connected.

## Needs Temitope

- Put the app on the phone from `pentad.vitalos.co.uk` and send a picture of the first screen.
- Delete the set-up token, `CLOUDFLARE_PROVISION_TOKEN` (the steps are in the chat).

## Blockers

- Finnhub and CoinGecko have not answered yet; the app does without them until they do.

## Links

- Plan: `docs/00-plan.md`
- Phases and gates: `docs/50-phases.md`
- Design: `design/README.md`
