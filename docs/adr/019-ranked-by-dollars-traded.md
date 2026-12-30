# ADR-019: The universe is ranked by dollars traded while Finnhub and CoinGecko are switched off

Status: accepted by the planner, 29 Dec 2026. A stopgap, and reversible. It ends when both providers have answered on their terms.

**Context.** Live data may start with Alpaca, SEC and FRED. Finnhub's and CoinGecko's terms are still being asked about, so
neither is called. The universe build took each company's market value, country and sector from Finnhub, and the coins' market
values and the currency rates from CoinGecko. Without them there is no universe, and without a universe no evening run.

**Decision.**

- `switched_off` in `config/providers.json` names the providers that are not asked at all, with a key or without one. A missing
  key alone switches nothing off: that stays a fault.
- `RANK_BY` in `config/trading.json` says what ranks the names. `dollars_traded` is close times volume on a usual day:
  the median over the market's days in the last 30, from Alpaca, for shares and coins alike. It is the median and not the average,
  because one huge day must not put a name first. `market_value` is the rule of ENG-001.
- The pool stays the Owner's list in `config/universe.seed.json`. The country and the sector come from SEC's record of the
  company: its business address, and its industry code grouped as in `config/sectors.json`. The market value is left empty.
- The build counts the companies whose record gives no address or no industry, in its `job_runs` row. Above 3 in 100 it stops with
  that as its reason, and the list in force stays: a format that changed must not empty the list quietly.
  The same goes for companies without a price on most of the last 30 days. Fewer are left out, and the row names each of them,
  and those Alpaca doesn't list. When one of the first ten of a group in force has no price or no
  address, it stops as well. The row also says how many coins had a usual day, because 20 are needed.
- Two share classes are one company when SEC gives them one id (ENG-002).
- A version made this way ends in `-traded`, so every run, row and export that names it says how it was ranked. Discover says it
  in words, and CoinGecko is not credited for a list it did not rank.
- An evening without a provider that is switched off counts as complete when nothing else is missing. Its note says "switched
  off by choice", and the Owner is told once.

- The first list never comes into force by itself: nothing would show that a large name is missing. The Owner is told who was left
  out and why, and the list is let in by hand (`docs/80-runbook.md`, "Let a list of names in").
- A list that waits is kept under a name made from what it holds, and the word by hand carries that name. So what comes into force is
  exactly what was read: nothing is built anew, and after three days it has to be built and read again.
- The Owner can give that word in the app too (`docs/47-api.md`, section 3). It needs the sign-in and no passkey while Pentad trades on
  paper: an open session can let in only a list that Pentad built itself, and every buy still asks for the passkey. Before real money, or if
  an order could ever go without a passkey, this is decided again.

**What is missing meanwhile.** Earnings dates and results against estimates, analyst recommendations, news from the second
source, market values, and the coins' supply and longer changes.

**The change back.** Take both names out of `switched_off` and set `RANK_BY` to `market_value`, in one pull request. The next
rebuild may then replace more than 20% of the names, which ENG-006 stops. That one rebuild is let through by hand, by the Owner
or the planner, after reading what the refusal says: `docs/80-runbook.md`, "Let a list of names in". No cron does it. Only a list
that was made while the one in force was ranked in the other way can be let in, so no later rebuild gets through like this.

**Consequences.** The names are the most traded of the pool, not the largest: a much traded smaller company can take the place
of a larger quiet one. Dollars traded in a coin are those on Alpaca alone, which is a small part of the whole market. The Phase 1
gate still wants every provider asked, so it stays red while two are switched off. Whether that may change is the Owner's to say.
