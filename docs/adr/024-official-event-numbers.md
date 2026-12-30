# ADR-024: The SEC's own event numbers hold a buy back

Status: accepted, 30 Dec 2026, on the Owner's yes. The list of trading halts is not used (see the end).

**Context.** An American company has to tell the SEC of grave events on Form 8-K within days, under fixed item numbers: 1.03 is bankruptcy, 4.02 says
that earlier accounts can no longer be relied on. Pentad read the filings and not their numbers. A headline may say the same later, or not at all.

**Decision.**

- The numbers are stored with the filing as the SEC gives them (`sec_filings.items`), from the structured list of a company's filings. Code turns them into
  fixed words of our own (`config/filing-items.json`), compared with the form's titles on
  <https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/how-read-8> (read by the Planner) and
  <https://en.wikipedia.org/wiki/Form_8-K>, which names all 32. No text of a filing is read, stored or given to a model.
- Some numbers stop new buys of that share for a while. Which, and for how many days, is in the rules and in `docs/33-risk-gate.md`. **The days are a
  judgement and not a measured optimum.** Nothing is ever sold for it, and no signal changes.
- **Not known is not "nothing".** Each whole reading of a company's list is on record, also when nothing in it was new (`list_reads`). A reading that failed
  leaves none, so one bad evening makes no name look unread for longer than it was. Every 8-K has a number: one that comes without is not stored, and its list
  doesn't count as read, so the next reading completes both. A name whose list was not read for too long makes a buy wait. A renamed share has the 8-Ks of
  its company, by the SEC's id, and its list counts only when they are found.
- **Names that file Form 6-K are not covered.** Foreign companies tell of events there, without numbers. No screen says otherwise.
- Before a buy goes on, the company's list is read again: the evening's reading can be a day old. When the SEC doesn't answer, the stored one stands, with
  its own time. These looks share the list's part of the SEC's calls a day, so they never take the evening's.

**Consequences.** The rule only ever keeps a buy from being made. Where the numbers stand in the SEC's answer is known from outside this project and was not seen
by the build, because the SEC's site refuses its session. So a company with an 8-K that comes without a number counts as not read. When that is so for more than a tenth of
the shares, and more than two, the evening is not whole and says why: an evening that buys nothing for want of these numbers must not look like a careful one.

**The list of trading halts is not used,** decided on 30 Dec 2026 and looked at again before real money. Nasdaq gives one away, and using it accepts a contract with
an indemnity in the Owner's name. Alpaca tells of a halt only on its live stream. What it would add is little: `docs/33-risk-gate.md`, "Known limits".
