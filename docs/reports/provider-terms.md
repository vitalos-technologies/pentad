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
| 4 | To Alpaca: may prices, figures worked out from them, and news text be sent to a service that only processes them for the Owner, such as the Claude API? | Alpaca's customer agreement (section 30): not to "reproduce, distribute, sell or commercially exploit the market data in any manner without written consent". It takes its meaning of "non-professional" from two exchange agreements. NYSE's says the subscriber "shall not furnish Market Data to any other person or entity", and counts "all information that derives from" it. Nasdaq's forbids providing "access to the Information to any other Person". Whether they bind a user of the free plan in full, and whether a processor counts as another person, is not said. No sentence about Benzinga or AI was found | Alpaca's news stays out of the model; figures worked out from prices may go in, for the Owner's own use. See below |
| 5 | To CoinGecko: may a history of its figures be kept? | Its API terms (version of 5 Sept 2025, read through a page reader, not word for word on the page) do not encourage storing. Stored data should be refreshed at least every 24 hours and protected by strong encryption, and be deleted at the end. Otherwise no copying, storing or deriving. They do not mention AI | Live data waits. Nothing of theirs is stored today |

**What holds on question 4.** Alpaca's news stays out of the model; figures worked out from prices may go in, for the Owner's own use. Nothing of
either is published or passed on.

Which providers' data the models get is decided in one place, `CONFIRMED` in `services/worker/src/agents/sources.ts`. Without Alpaca on
that list prices and charts go on, the manager is not asked, and no trade is proposed.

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
| CoinGecko (demo plan) | See question 5. Credit is required: "Powered by Coingecko" shown prominently, in a visible place beside the data and with a link; its brand guide gives the forms of words, "Powered by Coingecko API" among them | "Powered by CoinGecko API", with its link, wherever its figures show (DAT-043) | Probably; see section 4 |
| SEC EDGAR | "Information presented on sec.gov is considered public information and may be copied or further distributed by users of the web site without the SEC's permission" (read by the Owner on 30 Dec 2026, <https://www.sec.gov/about/privacy-information>). Fair access: at most 10 requests a second, a contact address in every request | Company figures and filings are stored and given to the Claude API. Under 7 requests a second, with a contact address in each | No, by that sentence. To be looked at again before there are other users |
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

## 3. The Intelligence Engine's sources

Read on 31 Dec 2026 on each source's own page (ADR-037). What follows from them stands in `config/intel-sources.json`, which the code reads. "Reader" means that a page reader quoted the page, because it refused this
session or was read that way only, so check the words before relying on them.

| Source | What its terms say | What the engine does |
| --- | --- | --- |
| GDELT | "available for unlimited and unrestricted use for any academic, commercial, or governmental use of any kind without fee"; "any use or redistribution of the data must include a citation to the GDELT Project and a link to this website (https://www.gdeltproject.org/)" (<https://gdeltproject.org/about.html>). It says nothing of the headlines inside, which are the publishers' | Keeps address, site, tone, themes and times. Code reads a headline while a file goes through, and lets it go: it isn't stored, shown or sent. Credit and link |
| SEC EDGAR | The sentence in section 2. Also "Current max request rate: 10 requests/second." (<https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data>, reader) | Keeps insider trades and the text of 8-K and 6-K filings, and may give both to the Claude API. At most 600 requests a day of its own, inside the budget it shares with the evening run |
| Alternative.me, Fear and Greed | "Commercial use is allowed as long as the attribution is given right next to the display of the data."; "You may not use our data to impersonate us or to create a service that could be confused with our offering."; "60 requests per minute enforced over a 10 minute window" (<https://alternative.me/crypto/fear-and-greed-index/>) | One figure a day, with the credit beside it. Three requests a day |
| Federal Reserve | "Unless otherwise indicated, information on Board's website is in the public domain and may be copied and distributed without permission. Please cite to the Board as the source of the information." (<https://www.federalreserve.gov/disclaimer.htm>) | Title, day and address of its press releases, with that credit. No photograph |
| US Treasury | **No terms on use were found**, neither on <https://home.treasury.gov/subfooter/site-policies-and-notices> nor on the page of its interest rates (<https://home.treasury.gov/treasury-daily-interest-rate-xml-feed>, reader). It is a table the US government publishes: "something created by a U.S. government officer or employee as part of their official duties" is a government work (<https://www.usa.gov/government-copyright>, reader), though that page warns that not everything on a government site is one | Four yields a day, with the source named |
| Bureau of Labor Statistics | "everything that we publish, both in hard copy and electronically, is in the public domain, except for previously copyrighted photographs and illustrations"; "we do ask that you cite the Bureau of Labor Statistics as the source" (<https://www.bls.gov/opub/copyright-information.htm>, reader). For its API: "Users of the public API should cite the date that data were accessed or retrieved using the API.", and the notice "BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov." (<https://www.bls.gov/developers/termsOfService.htm>, reader). Without a key 25 requests a day (<https://www.bls.gov/developers/api_faqs.htm>, reader) | Three figures a month, with that credit, the notice, and the time we had them. At most 20 requests a day |
| Bureau of Economic Analysis | "Unless stated otherwise, the information posted on this website may be used or reproduced without specific permission. A citation such as "Source: U.S. Bureau of Economic Analysis" would be appreciated." (<https://www.bea.gov/help/faq/147>) | Title, day and address of three releases, the figure for growth, and that credit |
| FRED, Alpaca | As in sections 1 and 2 | FRED: the days it gave the evening run, never for the analyst. Alpaca's prices: only what code worked out from them. Alpaca's news: never for the analyst |

None of them speaks of AI by name. Where a source allows every use, the register reads that as a yes; that is our reading, and not a lawyer's.

**The outlets of Market news** have a register of their own, `config/news-outlets.json`, and a table in ADR-040: what each one's terms allow a reader, and what they say about AI.

## 4. Not read

- **CoinGecko's API terms, on the page itself:** it refused the build session's own request (403). They were read through a page
  reader that quotes them, so check the words before relying on one.
- **SEC EDGAR:** its pages refuse the build session. The sentence about reuse is in section 2, read by the Owner; no seat has seen the
  page. `docs/40-data-spec.md` holds what was read at planning about its rate of requests.
- **FRED:** its API terms of use were read on 29 December 2026 (<https://fred.stlouisfed.org/docs/api/terms_of_use.html>). The bank's general legal terms they link to were not.
- **Benzinga's own terms:** Alpaca supplies its news; no agreement with Benzinga was found on Alpaca's pages.

## 5. Sources

- Alpaca, Terms and Conditions: <https://files.alpaca.markets/disclosures/library/TermsAndConditions.pdf>
- Alpaca, customer agreement: <https://files.alpaca.markets/disclosures/library/AcctAppMarginAndCustAgmt.pdf>
- NYSE, Market Data Display Services agreement: <https://files.alpaca.markets/disclosures/library/NYSE+Market+Data+Display+Services+Agreement.pdf>
- Nasdaq, Global Subscriber Agreement: <https://files.alpaca.markets/disclosures/library/NASDAQ+OMX+Global+Subscriber+Agreement.pdf>
- CoinGecko, API terms: <https://www.coingecko.com/en/api_terms>
- Finnhub, Terms of Service: <https://finnhub.io/terms-of-service>
- CoinGecko, Attribution Guide: <https://brand.coingecko.com/resources/attribution-guide>
