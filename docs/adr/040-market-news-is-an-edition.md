# ADR-040: Market news is an edition

Status: accepted, 1 Jan 2027, by the Owner: "Rework the news page, just a single dump list. Make it the top outlets news page."; and on news that came once a day: "But what about the real time price, movement, news".
It changes nothing about what Pentad may trade, spend or decide.

**Context.** Market news was one long list of what the evening run had stored from Alpaca, once a day.

**Decision.** This goes before ADR-010 for the page below its big story.

1. **The page is an edition.** A big story, Your stocks, up to five Top stories, Latest, and a block for each outlet; one row above chooses a section. One pure function lays it out (`packages/core/src/news/edition.ts`):
   the big story is never older than twelve hours, at most two Top stories are one outlet's while there are outlets, no story stands twice, and what several tell stands once. It takes a story of any kind, so that an article of Pentad's own can stand in it later.
2. **Alpaca is asked by day as well,** when somebody opens the page: one question about all names, at most every fifteen minutes. So its headlines are at most about fifteen minutes behind Alpaca when the page is opened, and nobody is asked while nobody looks.
   It has a switch of its own, `config/news-by-day.json`, and it is on.
3. **The evening comes first.** From 20:45 to 23:00 UK, and while a run has no end, nobody is asked. The last copy is shown with its time.
4. **The copy is one file in R2 that the next answer overwrites,** so that all copies of the Worker share it. Cloudflare's Cache API was the first thought, but Cloudflare says that it is not available to a Worker behind Access, which Pentad's is.
   Nothing goes into a table: the evening's news brake and the agents read those. It is no raw data in the sense of DAT-002, because no decision rests on it.
5. **Nothing of it reaches a model, the evening run, the news brake, a reading or an order** (CMP-015).
6. **What isn't stored can't be saved.** A bookmark points at a stored story, so a headline of the day has none until the evening has stored it, and it has no picture until then.
7. **The outlets' own feeds are the next step.** The page has their places already. On the sample it shows invented ones, each with its initials on a colour of its own and no logo; on real data there is none yet.

8. **What makes the page Pentad's own stands beside the headlines, not in them** (the Owner asked how it differs from the outlets). Your stocks come first: what is held, pinned, or has a proposal that waits. Beside a stock stands its move of today, and under a story about one stock
   one line with the engine's stored reading of that stock and its age, which leads to its page in Intelligence. Both are read as they are stored; no price and no model is asked. The line says whose reading it is, because no headline is ever judged. The readings rest on GDELT, whose credit stands at the foot.

**How it is held.** `packages/core/test/news-edition.test.ts` holds the edition, `services/worker/test/news.test.ts` how Alpaca is asked. For point 5 it is held twice: no file of the run, the agents, the engine or the broker reaches
this code, and a word that is planted in the copy turns up in no sheet, no table and no file of a whole evening, a practice evening and ten of them in a row (`evening-size.test.ts`, `rehearsal/`).

**Consequences.** The mockup's feature card, its title and its rows keep their looks; what stands below the card stands lower (`SHIFTED` in `scripts/design_check.mjs`). The section Watchlist is now Your stocks. Markets is gone: All has what it had.
