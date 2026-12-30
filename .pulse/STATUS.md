---
pulse: status/1
project: pentad
name: Pentad
repo: vitalos-technologies/pentad
visibility: public
stage: In build
health: green
progress: 87
health_reason: Live since 29 Dec 2026 behind the sign-in, on sample data. Paper mode, no broker connected.
updated: 2026-12-30
updated_by: pentad-02, the Planner (Claude Code, cloud)
---

# Pentad: status

## Summary

Pentad is a one-owner trading app: five agents research all the major US stocks, US-listed global companies and coins
each evening, propose trades, and the Owner approves each one on their phone. Paper money first. The app is live at its own
address behind the Owner's sign-in, on sample data, with a stand-in for the broker. Phases 1 to 8 are being built beside it.

## Now

- Which news sources count, and the SEC's event numbers (pt07, pt06, pt03); then the agents' two live tests once more.
- A notice for a holding without a fresh price (pt08), tests that wait for the data (pt05), the way a waiting look at the live version starts by itself (pt02).

## Next

- The Owner's yes to live data, then ten practice evenings on real prices and news, without orders.
- The Phase 4 report on those evenings: the Owner decides whether the paper account is connected.

## Needs Temitope

- Send a picture of the first screen, opened from the new icon on the phone.
- Delete the set-up token, `CLOUDFLARE_PROVISION_TOKEN` (the steps are in the chat).

## Blockers

- Finnhub and CoinGecko have not answered yet; the app does without them until they do.

## Links

- Plan: `docs/00-plan.md`
- Phases and gates: `docs/50-phases.md`
- Design: `design/README.md`
