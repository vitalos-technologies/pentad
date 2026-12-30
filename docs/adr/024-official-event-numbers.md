# ADR-024: The SEC's own event numbers hold a buy back

Status: accepted, 30 Dec 2026, by the Owner. The list of trading halts is not used (see the end).

**Who said what.** The Owner first said "yes, add the SEC event numbers and Nasdaq halt list", then "yes, leave out Nasdaq halts". Both reached the build passed on from
another session.

**Context.** An American company has to tell the SEC of grave events on Form 8-K within days, under fixed item numbers: 1.03 is bankruptcy, 4.02 says
that earlier accounts can no longer be relied on. Pentad read the filings and not their numbers. A headline may say the same later, or not at all.

**Decision.**

- The numbers are stored with the filing as the SEC gives them (`sec_filings.items`), from the structured list of a company's filings. Code turns them into
  fixed words of our own (`config/filing-items.json`), compared with the form's titles on
  <https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/how-read-8> (read by the Planner) and
  <https://en.wikipedia.org/wiki/Form_8-K>, which names all 32. No text of a filing is read, stored or given to a model.
- Three numbers stop new buys of that share for a while: 1.03 for 365 days, 4.02 for 90 and 3.01 for 30. The days stand once, in `config/trading.json`. **They are a
  judgement and not a measured optimum.** The rule never sells and never makes a "-": it only stops a new buy. An event that isn't known, or a list that was not read
  whole for 3 days, stops it too.
- The events stand on the stored Fundamentals sheet and in its text, with date and our own sentence, but not in what the model is asked. The rule is code. What a
  model thinks of a bankruptcy it can't check would be a guess that could help to bring about a sale.
- **Not known is not "nothing".** Each answer of the SEC about a company's list is on record, also when nothing in it was new (`list_reads`). When the SEC doesn't
  answer, nothing is written, so one bad evening makes no name look unread for longer than it was. Every 8-K has a number: when one comes without, it is not stored,
  and the answer is on record as "not known" (`files` is null). That takes the place of what an earlier answer said, and the next whole answer ends it. A list that was
  not read for too long makes a buy wait as well. A renamed share has the 8-Ks of its company, by the SEC's id, and its list counts only when they are found.
- An amended 8-K (`8-K/A`) counts like an 8-K, with its own date and its own numbers, and makes no news. `8-K12B`, `8-K12G3` and
  `8-K15D5`, which a successor files, are taken for ordinary ones. Any other form that begins with "8-K" makes the list "not known".
- **Names that file Form 6-K are not covered.** Foreign companies tell of events there, without numbers. No screen says otherwise. If one files an 8-K all the same, it counts
  like any other's.
- Before a buy goes on, the company's list is read again: the evening's reading can be a day old. When the SEC doesn't answer, the stored one stands, with
  its own time. When it answers with an 8-K that we can't read, nothing is known, and the buy waits. These looks stop once 1,000 such lists were read that day
  (`list_per_day`), so they never take the evening's calls, and they share one round's time with the prices and the splits.

**Consequences.** The rule only ever keeps a buy from being made. The replay of past years does not have it. Where the numbers stand in the SEC's answer is known from outside this project and was not seen
by the build, because its session may not ask the SEC's site. So a company with an 8-K that comes without a number counts as not read. When that is so for more than a tenth of
the shares, and more than two, the evening is not whole and says why: an evening that buys nothing for want of these numbers must not look like a careful one.

**The list of trading halts is not used,** decided by the Owner on 30 Dec 2026 and looked at again before real money. Nasdaq gives one away, and using it accepts a contract with
an indemnity in the Owner's name. Alpaca tells of a halt only on its live stream. What it would add is little: `docs/33-risk-gate.md`, "Known limits".
