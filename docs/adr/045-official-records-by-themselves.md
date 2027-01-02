# ADR-045: Official records stand on the News page by themselves

Status: accepted, 2 Jan 2027, by the Owner: "yes to all four", of which one was the table for official notices. The Owner, on news that a team of AI editors chooses: "another concern I have is that worthy important news being dropped because it doesn't make it past
the AI editors team". It changes nothing about what Pentad may trade, spend or decide.

**Context.** Regulators and statistics offices publish what moves markets in feeds of their own: an approved medicine, a blocked merger, a tariff, the rate of inflation. They are the first to say it, most of it is in the public domain, and each of
the feeds below allows it to be shown. Until now Pentad read only those of the economy, and the News page showed none. Any chooser, a person or a model, can leave out something that matters, and nobody would see that it did.

**Decision.**

1. **Nobody chooses.** Market news has a part of its own, Official news: what the offices of `config/official-sources.json` and the offices of the economy published in the last seven days. Each record is one line: the office's own title word for word, or for a figure
   one line that code fills in, the office's name, the time and a link to the office's page. No model reads, picks, orders or rewrites any of it (INT-084).
2. **A title that may point at a person isn't shown, and its notice is** (INT-085). A word that code doesn't know takes the title off; a name made of ordinary words alone can still be shown, which is rare. Code writes a neutral line in its place: "The European Commission has published a notice that names Kite Energy." It says "names" and not "about", because a firm can be the one that was wronged; it
   has the office's own name and never that of a feed or a section, which could say that it is a case; and it has no weight, mark or colour that another such line doesn't have. What names no stock of the list shares one line for its office and day, with the number, which leads to the office's own list. Nothing of the title or of the office's
   sentences leaves the Worker. Only the address of the page may hold words of it: the link needs it, no text shows it or reads it out, and a browser may show it when the link is held down. An accusation against a company is shown by its title when that gives nobody's name.
   **No line and no link** has a notice whose words speak to an AI, because the link could lead to them, and one that its office has withdrawn. They are counted among those that aren't there.
3. **Only the title is judged, because only the title is shown;** the office's sentences under it say who is a person. No subject is barred: a rule against words such as "death" would have kept off every medicine that lowers the risk of one.
4. **What is too light is not there:** each feed has a weight in the register, a decision and a stock of Pentad's list add to it, an office's own household (who joins it, where it meets) takes from it, and a line in code says from where a record is shown. Releases in another language, or off the subject where a feed is of everything an office does, aren't there either, unless they name a stock of the list. The page says how many of the last seven days' notices aren't there at all, so nobody has to believe that nothing was left out.
5. **One new table, `intel_notices`:** the title, the first lines, the address, the time the office gives and the time we had it. Rows are only added. A page that an office changes is a second row, and the newest one is shown.
6. **It reaches nothing else.** No agent, evening run, reading, alert, portfolio or order reads the table; a test names the files that may.
7. **The evening comes first.** Each feed is a job of its own at the end of the engine's turn, once an hour or every third, none from 20:45 to 23:00 UK. The SEC's feed counts in the engine's own share of the SEC's day.
8. One switch turns it off: `official` in `config/intelligence.json`. Each feed has one of its own in the register.

**How it is held.** `services/worker/test/intel/official.test.ts` with invented notices, hostile ones too; `daily.test.ts` and `dry-run.test.ts` run a whole evening and a practice evening without the table.

**Alternatives.** Let the editors of a later newsroom decide which records are shown: refused, for the Owner's reason. Show everything an office publishes: refused, because speeches, meeting notices and staff news would bury what matters. Keep a title off by a list of accusing words and first names: refused, because neither list is ever complete. So what isn't known to be harmless is off. Leave out the whole notice with its title: refused, for the Owner's reason again. Keep off every accusation: refused, because a case against a company that the
Owner holds is exactly what they need to see.

**Consequences.** About 230 calls a day to eleven feeds of nine offices. The FTC and the Energy Information Administration refused a plain request from where this was built, so both are off until the app itself was let in. The SEC's litigation releases are off as well, because nearly all are about people. What stands lower on the page moves down by four lines. About one title in five of those that weigh enough is replaced by a line of our own, nearly all of them cases against people. A page that only vanishes from a feed isn't noticed: a notice goes when its office says that it is withdrawn, or after seven days. The list of words is about 330 KB in the Worker and is read only when a title is judged.
