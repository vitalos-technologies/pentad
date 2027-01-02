# ADR-040: Market news is an edition, with the outlets' own feeds

Status: accepted, 1 Jan 2027, by the Owner: "Rework the news page, just a single dump list. Make it the top outlets news page."; and on news that came once a day: "But what about the real time price, movement, news".
The outlets, on the same day at 19:27 UK: "May the new News page show headlines with links from BBC, The New York Times, The Guardian, The Wall Street Journal, MarketWatch, Fortune, Nikkei Asia and CoinDesk?", for the Owner's eyes only. The Owner: "Yes".
Six of them, asked again on 2 January 2027: "May I switch on headlines from BBC News, The New York Times, The Guardian, The Wall Street Journal, MarketWatch and Fortune? Their terms speak against automatic reading, but only you read the page." The Owner: "yes to all four", of which this was the first.
Amended 2 January 2027: "Organise the news page too". Below the big story the page is laid out by subject, not by outlet.
It changes nothing about what Pentad may trade, spend or decide.

**Context.** Market news was one long list of what the evening run had stored from Alpaca, once a day. No source we had carries the large outlets' headlines in a form we may show: GDELT's are the publishers' own, and by INT-011 none of them is stored or shown.
The outlets themselves offer public feeds (RSS).

**Decision.** This goes before ADR-010 for the page below its big story.

1. **The page is an edition, laid out by subject.** A big story, Your stocks with one story for each stock, then Markets, Economy, Companies, Technology and Crypto with up to four stories each, and the outlets together in one place at the end; one row above chooses a section. One pure function lays it out
   (`packages/core/src/news/edition.ts`): the big story is never older than twelve hours, a section has no stock twice and at most two stories of one outlet while there are others, no story stands twice, and what several tell stands once. It takes a story of any kind, so that an article of Pentad's own can stand in it later.
   **The subject is found by plain rules** (`packages/shared/news-subjects.ts`): the headline's own words, the section in the story's address, and whether it names a stock or a coin. No model reads it, nobody is asked, and nothing is stored: it is worked out each time the page is made. What is about none of the five, such as film, food or sport, isn't on
   the front page; it stays in its outlet's own list, so that nothing is lost.
   **A wire's tag counts only where the headline names the stock,** because a story is often tagged with stocks it only touches. One whose headline doesn't name the stock still stands on the page, without the ticker. An official filing is the company's own and keeps it.
2. **Alpaca is asked by day as well,** when somebody opens the page: one question about all names, at most every fifteen minutes. So its headlines are at most about fifteen minutes behind Alpaca when the page is opened, and nobody is asked while nobody looks.
   It has a switch of its own, `config/news-by-day.json`, and it is on.
3. **The evening comes first.** From 20:45 to 23:00 UK, and while a run has no end, nobody is asked. The last copy is shown with its time.
4. **The copy is one file in R2 that the next answer overwrites,** so that all copies of the Worker share it, and it goes when nobody has opened the page for a day (DAT-063). Nothing says that Cloudflare's own cache works behind Access, where Pentad is.
   No headline goes into a table: the evening's news brake and the agents read those. It is no raw data in the sense of DAT-002, because no decision rests on it.
5. **Nothing of it reaches a model, the evening run, the news brake, a reading or an order** (CMP-015).
6. **What isn't stored can't be saved.** A bookmark points at a stored story, so a headline of the day has none until the evening has stored it, and it has no picture until then.
7. **The outlets' own feeds are read,** of those that are switched on, when somebody opens the page: all side by side, each at most every ten minutes, and an hour after one that refused. The register `config/news-outlets.json` has each one's address, hosts, terms and switch, and the day of the Owner's yes.
   A story has the outlet's name, its headline and a link. Each outlet has its initials on a colour of its own, drawn by the app: no picture and no logo. None of its stories can be saved, because none is stored. Each has `ai: no`, because none allows it in words; silence counts as no.
   The stocks a headline speaks of are found by the engine's plain rules, and only where those are sure.
8. **An outlet that gives nothing isn't on the page.** One that refuses, sends something that is no feed, an empty one or nothing in time is left out without a word there. Sources (73) lists each of the page's sources with its last good answer or what it did instead.
   No other way to it is tried: no other address, no other name for the program.
9. **What makes the page Pentad's own stands beside the headlines, not in them** (the Owner asked how it differs from the outlets). Your stocks come first, one place for each: what is held, pinned, or has a proposal that waits. Beside a stock stands its move of today, and under a story about one stock
   one line with the engine's stored reading of that stock and its age, which leads to its page in Intelligence. Both are read as they are stored; no price and no model is asked. The line says whose reading it is, because no headline is ever judged. The readings rest on GDELT, whose credit stands at the foot.
10. **Nobody but the Owner opens Market news in production,** no session and no test: the outlets' terms are for one person's own reading.

## The outlets

Seven are on and CoinDesk is off. The Owner said yes to all eight by name on 1 January, but that question didn't say that the terms of seven speak against automatic reading, by their own words or as others quote them. So those seven stayed off.
BBC News, The New York Times, The Guardian, The Wall Street Journal, MarketWatch and Fortune offer their feeds for a person's own use, or for a website. They went on with the Owner's word of 2 January, given in the knowledge of that. CoinDesk's terms ask for its own permission in writing, and it waits for that.

Terms read on 1 January 2027. "At the outlet": on its own page. "Quoted": that page could not be opened from where this was built, and the words come from somebody who quotes them; the addresses are in the register. What they say about AI was read at each outlet.
Every one of them is for a person's own, non-commercial use, but for the BBC's, which asks a business for permission. An app that helps its owner to trade could be read as commercial; that is the Owner's risk to take.

| Outlet | What its terms allow | Read | What speaks against it | Feed tried from here |
| --- | --- | --- | --- | --- |
| BBC News | Its feeds may be used on a website, unchanged, with "BBC News" and a link, without its logo | quoted | It is also quoted with "You're not allowed to pluck metadata from our content or RSS feeds". On since the Owner said yes knowing that | no |
| The New York Times | Personal use in a news reader or a non-commercial blog, with credit | quoted | Its general terms are quoted with a ban on "robots, spiders, scripts" and any other device "designed to data mine or scrape the Content", though it offers the feeds. On since the Owner said yes knowing that | no |
| The Guardian | Its feeds are for personal, non-commercial use, as others retell it | quoted | Others list it among those that forbid "scraping" and "text and data aggregation" without approval; its own page could not be opened. On since the Owner said yes knowing that | no |
| The Wall Street Journal, MarketWatch | Feeds for an individual's personal, non-commercial use | quoted | **Dow Jones also forbids collecting its content by an automated device,** which doesn't fit well with the feeds it offers. On since the Owner said yes knowing that | no |
| Fortune | Personal, non-commercial use of its feed; no advertising in it, no framing | at the outlet | **It forbids automatic ways of getting information "from or through the Web Site",** though it offers the feed. On since the Owner said yes knowing that | yes |
| Nikkei Asia | For individuals in a news reader, personal and non-commercial; no passing on | at the outlet | Its feed has no times: its stories stand in its own list and block only | yes |
| CoinDesk | Personal, non-commercial use. It gives out its feed's address itself | at the outlet | **Its terms forbid "any robot, spider, scraper, or other automated means to access the Services" without written permission, and say nothing of the feed.** So it stays out until CoinDesk allows it in writing | no |

## Left out

| Outlet | Why |
| --- | --- |
| CNBC | Its terms forbid automated tools and any use outside its own services, and its feed refused us |
| Bloomberg | Forbids automated access and keeping a copy without consent |
| Reuters | Has had no public feed since June 2020 |
| Associated Press | No public feed found |
| Financial Times, The Economist | Unclear whether a reader of our own is allowed |
| Business Insider, Investor's Business Daily | Their terms were not found |
| Yahoo Finance | The address of its feed answers 404 |

**When other people use Pentad** none of this holds any more: then each outlet with `readers: one` needs a licence or goes (`docs/90-compliance.md` section 2).

**How it is held.** `packages/core/test/news-edition.test.ts` holds the edition, `services/worker/test/news-subjects.test.ts` the subjects and the tickers with invented headlines, `services/worker/test/news.test.ts` how Alpaca is asked, and `news-outlets.test.ts` plants feeds, hostile ones too, and holds the limits, the quiet hours and the register. For point 5 it is held twice: no file of the run, the agents, the engine or the broker reaches
this code, and a word that is planted in the copy turns up in no sheet, no table and no file of a whole evening, a practice evening and ten of them in a row (`evening-size.test.ts`, `rehearsal/`).

**Consequences.** The mockup's feature card, its title and its rows keep their looks; what stands below the card stands lower (`SHIFTED` in `scripts/design_check.mjs`). The section Watchlist is now Your stocks, and Markets is back with the other subjects. Top stories, Latest and a block for each outlet are gone: they stood for one day.
