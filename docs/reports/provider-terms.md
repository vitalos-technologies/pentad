# Provider terms

What each data provider's terms say about the way Pentad uses it: one person, his own account, nothing shown to anyone else
(CMP-006). Read on 29 Dec 2026 on the providers' own pages. This page is not legal advice; the last column of section 2 is
what a solicitor would have to look at first.

## 1. What this asks of the Owner

| # | What | Why |
| --- | --- | --- |
| 1 | Sign up at Finnhub as a private person, under his own name and a private address, and not as a business expense | Finnhub's plans are for personal use. Its terms exclude any business, "even internally", without written approval, and name registering under a business name and deducting the cost as reasons a person does not qualify |
| 2 | Decide whether Pentad may send Finnhub's data to the Claude API, or ask Finnhub in writing | Its terms forbid sharing data "or derived results" with any third party without written approval. Whether a service that only processes the text for him counts as one is not said. The same question stands for the other providers |
| 3 | Know that ending Finnhub means deleting its data | "All data must be deleted should your subscription to that data ends." Pentad keeps everything it stores (`docs/40-data-spec.md` section 8), so this would be a deletion he orders |

Until he decides on 2, nothing changes in practice: there are no keys, and no agent has been sent any provider's data.

## 2. Provider by provider

| Provider | What its terms say | Pentad today | Would not cover a product with other users |
| --- | --- | --- | --- |
| Alpaca (prices, news, calendar) | Services and content "solely for your own personal and non-commercial purposes". No part may be copied, republished or distributed for publication or for a commercial enterprise without written consent | One person's own account and app, behind a sign-in. Prices and news are stored for his own use and never published | Yes: showing its prices or news to anyone else |
| Alpaca's news sources | Each item belongs to its source; Alpaca's terms treat it as third-party content | Headline, at most 300 characters and a link, with the item's own source named (DAT-025, CMP-005) | Yes |
| Finnhub (free plan) | Section 1. Also at most 30 calls a second on every plan | Earnings dates and results, recommendation counts, profiles, backup news | Yes: personal use only, no redistribution |
| CoinGecko (demo plan) | Credit is required, in a visible place beside the data and with a link; its brand guide gives the forms of words, "Powered by Coingecko API" among them | "Data from CoinGecko" wherever its figures show (DAT-043). The link and one of its own forms of words are still to be added to the screens | Probably; see section 3 |
| SEC EDGAR | see section 3 | Under 7 requests a second, with a contact address in each | see section 3 |
| FRED | see section 3 | Not used before Phase 7 | see section 3 |

## 3. Not read

- **CoinGecko's API terms:** the page refused the build session (403). The attribution guide was read; the terms were not.
- **SEC EDGAR:** its pages refuse the build session. `docs/40-data-spec.md` holds what was read at planning: no key, at most
  10 requests a second, a contact address in every request. Waiting: `SEC_CONTACT_EMAIL`.
- **FRED's terms of use:** the page could not be reached. To be read before its first use in Phase 7.
- **Alpaca's customer agreement and the exchanges' own data agreements:** they come with opening an account and are the
  Owner's to accept.

## 4. Sources

- Alpaca, Terms and Conditions: <https://files.alpaca.markets/disclosures/library/TermsAndConditions.pdf>
- Finnhub, Terms of Service: <https://finnhub.io/terms-of-service>
- CoinGecko, Attribution Guide: <https://brand.coingecko.com/resources/attribution-guide>
