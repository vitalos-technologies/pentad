# Assumptions and open questions

Nothing here blocks the build. Each assumption (A) is what the build does. Each question (Q) has a default the build
uses until the Owner answers. Changing an answer is a config change unless the line says otherwise.

## Assumptions

| Id | Assumption | Where it lives | Cost of changing later |
| --- | --- | --- | --- |
| A-001 | "All the major names" = 100 US + 30 US-listed global + 20 coins, by market value | `config/trading.json` | none: three numbers |
| A-002 | The pinned list has five slots, as the mockup's "Your five" shows; what is followed beyond them, up to 50 in all, reaches nothing of the evening (ADR-004, amendment) | `WATCHLIST_SLOTS`, `WATCHLIST_MOST` | small: the heading "Your five" becomes "Your watchlist" above five |
| A-003 | Every order needs the Owner's approval during the paper trial | `APPROVAL_MODE` | an Owner decision and a new trial segment |
| A-004 | Sentiment reads news; where the mockup says "on X" or "X posts", the live app says "in the news" and "News"; the third risk-limit row shows the AI budget | `X_ENABLED`, APP-014 | none: switch X on and the mockup's wording returns |
| A-005 | Over-the-counter global names stay off until Phase 1 proves prices arrive for them | `UNIVERSE_ALLOW_OTC` | none |
| A-006 | Pentad lives in the Owner's existing Cloudflare account with Workers Paid | `KICKOFF.md` | small |
| A-007 | Prices round to $0.10 at $100 or more and $0.01 below (this reproduces the mockup's $414.00, $379.60 and $170.20) | `config/trading.json` | none |
| A-008 | The run starts at 21:15 UK every day, including days the US market is closed (coins only on those days) | `RUN_TIME_LONDON`, ARC-004 | none |
| A-009 | A sell closes the whole position; no trimming, adding or shorting in version one | ENG-054 | medium: sizing and the gate grow |
| A-010 | Asset logos are drawn initials in a coloured circle; the mockup's little pictures are sample art for invented names | APP-013 | medium: real logos need a licensed source |
| A-011 | The mockup's two page heights (845 and 703 px) are one app on one phone; the bottom bar is one size | `design/README.md` | none |
| A-012 | The benchmark "buy and hold" is the trial's first-day universe in equal parts, never rebalanced | SCR-001 | starts a new segment |
| A-013 | A call is counted when the manager's action on a name changes; band 2% for shares, 4% for coins; horizon 5 trading days | SCR-010 | starts a new segment |
| A-014 | Limits are read-only in the app; raising one is a commit with an ADR | RSK-040 | small: an editing screen |
| A-015 | No third-party error or analytics service | OPS-004 | small |

## Questions for the Owner (defaults in force)

| Id | Question | Default | Needed by |
| --- | --- | --- | --- |
| Q-001 | Which five names start pinned? | the five largest US companies in the first universe build | Phase 2 |
| Q-002 | Is there an original vector of the Pentad logo? | the redraw in `design/brand/logo.svg` | Phase 0 |
| Q-003 | Are the eight go-live conditions right? | as written in `docs/55-evaluation-protocol.md` | before Phase 9 starts |
| Q-004 | Starting cash for the paper trial? | $100,000, as the mockup's figures imply | Phase 9 |
| Q-005 | Monthly limit on the Anthropic key? | answered 30 Dec 2026: Pentad stops itself at $6.00 a day, and the limit at Anthropic is higher, as the outer net (ADR-027) | done |
| Q-006 | Which address is the SEC contact header and the Access login? | the Owner's Vitalos work address | day 0 |
| Q-007 | Turn X posts on for the pinned five ($2 a day)? | off | any time |
| Q-008 | A custom domain (for example pentad.vitalos.co.uk)? DNS is the Owner's to change | answered 29 Dec 2026, 16:05 UTC: yes, `pentad.vitalos.co.uk` for production, in place of the answer of that morning. No passkey exists yet, so none is lost (ADR-018, section 4). Preview keeps Cloudflare's address | `docs/80-runbook.md`, "Production's own address" |
| Q-010 | Will Alpaca open a live account for you as a UK resident? Paper needs only an email | checked at Phase 10 (BRK-051); nothing before then depends on it | Phase 10 |
| Q-011 | After a 2% loss day, may the Owner still sell through Pentad? | answered 29 Dec 2026, "Yes to all": only buys stop, until the next day's evening run has completed (ADR-016) | done |
| Q-012 | Coin buys: market order as in the mockup, or a limit order that can never cost more than shown? | answered 29 Dec 2026: a limit order (ADR-015) | done |
| Q-013 | Should "Resume trading" need the passkey too? | answered 29 Dec 2026: yes, with a proof made for the stop it ends (ADR-018) | done |
| Q-014 | When Pentad's own price of a coin's leftover under $10 cannot be read, may the last one stand in for up to 60 minutes before the notice and the stop on trading? | no: the notice at once and the stop after ten minutes (RSK-030). It is asked with a number if that stops trading more than once in the first two weeks on paper (draft #116) | Phase 9 |
| Q-009 | Should skipped proposals be re-offered the next day if the checks still agree? | yes: a new proposal from the new run | Phase 4 |
| Q-015 | Phase 4 needs ten evenings that publish without breaking a rule. May ten runs of the whole chain on invented data count instead, to reach the go earlier? | no: only evenings on real data count (`docs/50-phases.md`, Phase 4) | Phase 4 |

## Later (not in version one; what would have to be true first)

| Idea | First |
| --- | --- |
| Code picks the day's strongest names for the Today screen instead of pins | the scorecard shows the candidate ranking is worth following |
| Automatic approval for small paper trades | 4 clean weeks; Owner decision; new segment |
| X posts for Sentiment | Owner approves the spend; Sentiment is the weak check |
| No new buy in the days just before a name's earnings | the replay or the trial shows earnings gaps hurting |
| Values shown in pounds | the Owner asks; a currency source is added |
| Trailing stops, trims and adds | version one's exits measured |
| A second broker for names not listed in the US | adapter proven on Alpaca; legal and account checks |
| Other users | a UK solicitor's review; a different product |
| Long rows split in the nightly export | `value_lines` keeps a trial's whole history in one row and grows by about 92 bytes a trading day; past 100 KB, after roughly four years, the export could not be restored (it says so in its job row) |
| Trained models | a batch job outside the Worker; evidence that the rules are the limit |
