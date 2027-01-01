# Compliance guardrails

This page is not legal or financial advice, and nobody who wrote it is a lawyer or a financial adviser. It records how
Pentad is kept inside the simplest position: a personal tool the Owner uses on his own account.

## 1. The position Pentad is built for

- One user: the Owner. His own Alpaca account, his own money, his own decisions.
- Pentad gives no advice to anyone else, manages nobody else's money, has no sign-up and is not marketed.
- During the paper trial no real money moves at all.

## 2. What would change that position (each needs a UK solicitor first)

| Change | Why it matters |
| --- | --- |
| Letting other people use it | giving people trade calls, or placing trades for them, can be regulated activity in the UK |
| Charging for it, or marketing it | financial promotion rules |
| Pooling money | running money for other people can be regulated activity in the UK |
| Showing the track record publicly | promotion rules and the care needed with past-performance claims |

- **CMP-001** · P0 · There is no sign-up, invite or share route; the Access policy allows one email; a test asserts no second account can be created through the API.
- **CMP-002** · P6 · No screen, notification or agent text promises a result; the banned-words lint covers app copy and agent output, and the allowed phrases are only those listed in `scripts/banned_words.yaml`.
- **CMP-003** · P6 · While trading is paper, every screen shows the Paper mode pill and every order surface says "Alpaca paper" and "No real money moves", as the mockup does.
- **CMP-004** · P6 · Sample data is always labelled "Sample data" and can never be mixed with real data on one screen.
- **CMP-005** · P7 · News is shown as headline and a link to the source, with the source credited; no summary, because the mockup has none, and no article is reproduced.
- **CMP-006** · P1 · Each provider's terms for personal use are noted in `docs/reports/provider-terms.md` in Phase 1, with anything that would not cover a product with other users flagged for the solicitor.
- **CMP-007** · P10 · The live-readiness report reminds the Owner that taxes on gains, Alpaca's account terms for UK residents and the suitability of the risk are his to check, and that Pentad does none of it for him.
- **CMP-008** · P6 · The logo and name are the Owner's; no third-party logo or trademark is shown in the app (asset logos are drawn initials).
- **CMP-015** · P11 · Nothing that Market news fetches for itself (DAT-062) reaches a model, the evening run, the news brake, a reading of the Intelligence Engine or an order, and no table holds it. An outlet has its name, its headline unchanged and a link; none of its text, no picture of it and no logo.

## 3. Data protection

Pentad stores the Owner's email (for Access) and his own trading records. No other person's data. If other users are
ever added, a data-protection review is part of the solicitor's work.
