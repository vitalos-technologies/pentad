# Provider terms

What each data provider's terms say about the way Pentad uses it: one person, his own account, nothing shown to anyone else
(CMP-006). Read on 29 Dec 2026 on the providers' own pages. This page is not legal advice; the last column of section 2 is
what a solicitor would have to look at first.

## 1. What this asks of the Owner

| # | What | Why |
| --- | --- | --- |
| 1 | Sign up at Finnhub as a private person, under his own name and a private address, and not as a business expense | Finnhub's plans are for personal use. Its terms exclude any business, "even internally", without written approval, and name registering under a business name and deducting the cost as reasons a person does not qualify |
| 2 | Decide whether Pentad may send Finnhub's data to the Claude API, or ask Finnhub in writing | Its terms forbid sharing data "or derived results" with any third party without written approval. Whether a service that only processes the text for him counts as one is not said. The same question stands for the other providers |
| 3 | Know that ending Finnhub means deleting its data | "All data must be deleted should your subscription to that data ends." Pentad keeps everything it stores (`docs/40-data-spec.md` section 8), so ending it means a deletion that only the Owner orders. No agent and no job does it |

Decided on 29 Dec 2026, until Finnhub has answered in writing: its data stays out of what the model reads, and the live data
is not switched on (`docs/80-runbook.md`). No agent has been sent any provider's data yet.

### Two more questions: one decided, one open before live data

| # | Question | What the terms say | Until it is answered |
| --- | --- | --- | --- |
| 4 | To Alpaca: may prices, figures worked out from them, and news text be sent to a service that only processes them for the Owner, such as the Claude API? | Alpaca's customer agreement (section 30): not to "reproduce, distribute, sell or commercially exploit the market data in any manner without written consent". It takes its meaning of "non-professional" from two exchange agreements. NYSE's says the subscriber "shall not furnish Market Data to any other person or entity", and counts "all information that derives from" it. Nasdaq's forbids providing "access to the Information to any other Person". Whether they bind a user of the free plan in full, and whether a processor counts as another person, is not said. No sentence about Benzinga or AI was found | Not answered clearly. Decided by the Owner on 29 and 30 Dec 2026: Claude may read it, for the Owner's own use only, without waiting for the answer. See below |
| 5 | To CoinGecko: may a history of its figures be kept? | Its API terms (version of 5 Sept 2025, read through a page reader, not word for word on the page) do not encourage storing. Stored data should be refreshed at least every 24 hours and protected by strong encryption, and be deleted at the end. Otherwise no copying, storing or deriving. They do not mention AI | Live data waits. Nothing of theirs is stored today |

**What was decided on question 4.** Alpaca's first answer, of 29 Dec 2026, was written by its automated support. It says two things
that do not fit together. On one side, its market data may be used for the customer's own trading, research and analysis, and it
names no rule that a personal summary needs written consent, but it does not give that consent either. On the other, it does not treat handing the data to a separate AI
provider in the same way as the customer's own research. Showing the data or passing it on to others is not allowed, nor is a product
for customers. What the exchanges' own subscriber agreements (NYSE, Nasdaq) say to this was not answered.

**A second answer**, from a person at Alpaca and passed on on 30 Dec 2026: its free plan is enough for own trading, research and
development, and data may be stored for that use within the limits of its API. It does not say whether an AI service that only works
for the account holder counts as "others".

**A plain yes or no has been asked for in writing, and it is open.** So nothing here says that Alpaca has allowed it.

**The Owner decided on 29 Dec 2026, and again on 30 Dec 2026 with both sides of that first answer in view, not to wait for it:** the
Claude API may read Alpaca's prices and news for the Owner's own use only, and nothing of them is published or passed on. It is the
Owner's decision and the Owner's risk, not a finding that every agreement allows it. If the answer is no, the Owner decides again at once. Taking
Alpaca's data away from the models is one line, `CONFIRMED` in `services/worker/src/agents/sources.ts`, and the few tests that
expect it there: prices and charts go on, Sentiment gets no news, the manager is no longer asked, and no trade is proposed.

**What question 5 means for Pentad.** Every day adds a new row of coin figures and a raw file, and neither is ever removed,
so all but the newest are older than 24 hours. The smallest change, if CoinGecko says no: do not store its raw files, and
keep one row for each coin that the next day's figures replace. What is lost is the replay of old coin figures; a fact sheet
still shows what an agent read. This would be an exception to "raw data is append-only" and needs an ADR.

## 2. Provider by provider

| Provider | What its terms say | Pentad today | Would not cover a product with other users |
| --- | --- | --- | --- |
| Alpaca (prices, news, calendar) | Services and content "solely for your own personal and non-commercial purposes". No part may be copied, republished or distributed for publication or for a commercial enterprise without written consent. Its data is for non-professional customers: a person, for personal, non-business use. See question 4 | One person's own account and app, behind a sign-in. Prices and news are stored for his own use and never published | Yes: showing its prices or news to anyone else |
| Alpaca's news sources | Each item belongs to its source; Alpaca's terms treat it as third-party content | Headline, at most 300 characters and a link, with the item's own source named (DAT-025, CMP-005) | Yes |
| Finnhub (free plan) | Section 1. Also at most 30 calls a second on every plan | Earnings dates and results, recommendation counts, profiles, backup news | Yes: personal use only, no redistribution |
| CoinGecko (demo plan) | See question 5. Credit is required: "Powered by Coingecko" shown prominently, in a visible place beside the data and with a link; its brand guide gives the forms of words, "Powered by Coingecko API" among them | "Powered by CoinGecko API", with its link, wherever its figures show (DAT-043) | Probably; see section 3 |
| SEC EDGAR | see section 3 | Under 7 requests a second, with a contact address in each | see section 3 |
| FRED | Its API terms ask for a notice, shown prominently: "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis." Series owned by others need their owner's permission for anything but personal use. Not for an application that replaces FRED's own site. AI and storing are not mentioned | Only the days of four releases, for the Calendar, with that notice at its foot. No figure of a series, and no agent gets the days | Perhaps not: days alone are no series, but it was not asked |

### If Finnhub says no: can SEC's data build the list of shares?

A look only; nothing is built. **None of this was tried on real companies:** SEC refuses the build session, so it comes from
general knowledge of SEC's files, and the counts below are estimates by hand, not results.

The list needs three things of each company. SEC would give them like this:

| Needed | From | How good |
| --- | --- | --- |
| Country | the business address in the company's submissions file, which the run reads every evening already | the same idea as today: where it is run from, not where it is registered |
| Sector | the SIC code in the same file | complete, but an old scheme: it needs a table from about 400 codes to our sectors, and puts some large technology names in odd places |
| Market value | shares times Alpaca's price. Shares from the report's diluted share count, which we fetch already, or from the cover page | see below |

What fails for market value:
- **Foreign companies listed as ADRs.** One ADR can stand for several shares, or for half of one, and SEC's structured data
  does not carry the ratio. Without it the value can be wrong tenfold. Perhaps half of the 30 global names have a ratio other than one to one.
  A short table kept by hand would fix those, and would have to be checked at every change.
- **Two share classes.** The cover page gives each class by itself, and SEC's per-concept answers leave such split figures
  out. The diluted count usually covers all classes together, so it is the better source. Berkshire Hathaway counts in
  class A shares, so its B share would come out about 1,500 times too large.
- **Yearly filers (20-F, 40-F).** Their count can be over a year old, and not all tag it.

Estimate: nearly all of the 100 US names would come out close enough to rank, and about half of the 30 global ones without
the table of ratios. Ranking forgives small errors: only names near the cut change places.

**Suggestion:** keep Finnhub for now. With the first run that has `SEC_CONTACT_EMAIL`, work out both values for the pool and
compare them; then the count is a result. If it holds, SEC is the better source even after a yes, because its data comes
without such terms.

## 3. Not read

- **CoinGecko's API terms, on the page itself:** it refused the build session's own request (403). They were read through a page
  reader that quotes them, so check the words before relying on one.
- **SEC EDGAR:** its pages refuse the build session. `docs/40-data-spec.md` holds what was read at planning: no key, at most
  10 requests a second, a contact address in every request. Waiting: `SEC_CONTACT_EMAIL`.
- **FRED:** its API terms of use were read on 29 December 2026 (<https://fred.stlouisfed.org/docs/api/terms_of_use.html>). The bank's general legal terms they link to were not.
- **Benzinga's own terms:** Alpaca supplies its news; no agreement with Benzinga was found on Alpaca's pages.

## 4. Sources

- Alpaca, Terms and Conditions: <https://files.alpaca.markets/disclosures/library/TermsAndConditions.pdf>
- Alpaca, customer agreement: <https://files.alpaca.markets/disclosures/library/AcctAppMarginAndCustAgmt.pdf>
- NYSE, Market Data Display Services agreement: <https://files.alpaca.markets/disclosures/library/NYSE+Market+Data+Display+Services+Agreement.pdf>
- Nasdaq, Global Subscriber Agreement: <https://files.alpaca.markets/disclosures/library/NASDAQ+OMX+Global+Subscriber+Agreement.pdf>
- CoinGecko, API terms: <https://www.coingecko.com/en/api_terms>
- Finnhub, Terms of Service: <https://finnhub.io/terms-of-service>
- CoinGecko, Attribution Guide: <https://brand.coingecko.com/resources/attribution-guide>
