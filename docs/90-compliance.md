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
| Letting other people use it | giving people trade calls, or placing trades for them, can be regulated activity in the UK. And on the day a second person can sign in, every outlet with `readers: one` in `config/news-outlets.json` goes from Market news or needs a licence: its terms allow personal, non-commercial use only (all but BBC News, which asks a business for permission) |
| Charging for it, or marketing it | financial promotion rules |
| Pooling money | running money for other people can be regulated activity in the UK |
| Showing the track record publicly | promotion rules and the care needed with past-performance claims |

- **CMP-001** · P0 · There is no sign-up, invite or share route; the Access policy allows one email; a test asserts no second account can be created through the API.
- **CMP-002** · P6 · No screen, notification or agent text promises a result; the banned-words lint covers app copy and agent output, and the allowed phrases are only those listed in `scripts/banned_words.yaml`.
- **CMP-003** · P6 · While trading is paper, every screen shows the Paper mode pill and every order surface says "Alpaca paper" and "No real money moves", as the mockup does.
- **CMP-004** · P6 · Sample data is always labelled "Sample data" and can never be mixed with real data on one screen.
- **CMP-005** · P7 · News is shown as headline and a link to the source, with the source credited; no summary, because the mockup has none, and no article is reproduced. It holds for the outlets' own feeds as well (CMP-015), and for the records of official bodies, whose terms and credits are in `config/official-sources.json` (INT-084).
- **CMP-006** · P1 · Each provider's terms for personal use are noted in `docs/reports/provider-terms.md` in Phase 1, with anything that would not cover a product with other users flagged for the solicitor.
- **CMP-007** · P10 · The live-readiness report reminds the Owner that taxes on gains, Alpaca's account terms for UK residents and the suitability of the risk are his to check, and that Pentad does none of it for him.
- **CMP-008** · P6 · The logo and name are the Owner's; no third-party logo or trademark is shown in the app (asset logos are drawn initials).
- **CMP-015** · P11 · An outlet's feed is read only when the Owner has said that it may be: `config/news-outlets.json` keeps the day, what the outlet's terms allow, what they say about AI, where that stands and when it was read, and ADR-040 what speaks against it. A story has the outlet's name, its headline unchanged and a link to the outlet; no text, no picture and no logo of the outlet. Nothing that Market news fetches for itself reaches a model, the evening run, the news brake, a reading of the Intelligence Engine or an order, and no table holds it. An outlet that refuses is not pressed: it is left out, and Sources says so.

## 3. Data protection

Pentad stores the Owner's email (for Access) and his own trading records. No other person's data. If other users are
ever added, a data-protection review is part of the solicitor's work.
