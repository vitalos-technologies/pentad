# ADR-023: News counts only from a list of sources

Status: accepted, 30 Dec 2026, by the Owner. Reversible until the paper trial starts; after that a change begins a new segment (ADR-009).

**Who said what.** A short list of known sources, starting with Benzinga, was proposed to the Owner, who said: "yes to the trusted sources
list, go ahead", and: "Add the top newsroom too". Six were then named to the Owner, with the warning that fewer sources can also hide
true news: Benzinga, Reuters, Bloomberg, Dow Jones with The Wall Street Journal, the Associated Press and the Financial Times. The answer
was: "use those six sources". All of it reached the build passed on from another session. A source is added only on the Owner's own word.

**Context.** Alpaca passes on news of one or more feeds, and its field `source` says which feed a story came from. Until now a story of any
of them counted alike.

**Decision.**

- Only a story whose `source` is on the list (`TRUSTED_SOURCES` in `config/trading.json`) goes on Sentiment's sheet. The name is compared
  whole; only capitals and spaces around it do not matter. A name that merely contains one of ours is somebody else, and so is a story with no source.
- Every other story is still stored, and Market news may show it with its credit. No model reads it and it counts for nothing.
- The evening's record says how many stories were left out, from which sources, and how many names had too few left because of it. When
  nine in ten stories or more were left out the run is incomplete, and the Owner reads why. An evening without any story is not that.
- No new provider, and nobody's website is read.

**Consequences.** Less unknown text reaches a model. It has a price: true news from another source is left out as well, a warning
among it, so the record counts both. A name with one to three stories left reads "Not
enough news", and one with none left "No data".

What is not known yet: which values Alpaca sends. Its pages give one example, "fiscal.ai", and no list, and they name none of the six
(read on 30 Dec 2026). As far as we know the Owner had not been told that when the six were approved. The list holds them in eight
spellings, because the right ones are not known either. So no page and no screen says that Pentad reads Reuters or any other of them,
and no practice evening is held before the list was compared with real values.

## Working without news

Decided by the Owner on 30 Dec 2026: "yes, start the practice evenings without news as a check". It reached the build passed on from another
session. The setting is `WITHOUT_NEWS` in `config/trading.json`, and it is on. The list of six newsrooms stays as it is, for the day a source names them.

- With it no story reaches a model. Sentiment is not asked and has no opinion (`=`, which is never a reason to buy), and no earlier opinion of it is carried on.
- The evening says once "News isn't used: no source on your list", on the Daily run in Sentiment's row and in the practice report, and is not marked as incomplete for that. Every other fault of the news stays a
  fault: a feed that couldn't be read is still told.
- No rule for a proposal changes. A buy needs two checks that agree, and those can then only be Fundamentals and Technicals. The stop after a grave word to the SEC (ADR-024) stays.
- **What is given up.** Sentiment is a brake as well: one negative check stops a buy. While news isn't used that brake is off, so bad news can neither hold a buy back nor be a
  reason to sell. What still stops a name is its figures, its trend, the grave numbers of the SEC, the limits and the Owner. It is looked at again before the paper account is connected.
- **No coin can be proposed for buying while CoinGecko is off** (`docs/reports/provider-terms.md`): a coin then has no Fundamentals, so at most one check can agree, and two are needed.
- News is still collected and shown on Market news.
- Alpaca's news stays out of the model also when this setting is off (`services/worker/src/agents/sources.ts`). It can only be switched off once a source of news is on that list.
- Changing it after the paper trial has started begins a new segment (ADR-009).

## The news brake

Decided on 31 Dec 2026, when the Owner chose to go on with Alpaca's feed: news is not used as a check, but a grave headline may stop a buy.

- **Plain code reads the headlines and no model does.** A closed list of words (`packages/core/src/newsstop.ts`) knows seven topics: bankruptcy, accounts that can't be relied on, fraud, delisting, a halt in trading,
  recall, investigation. The manager learns only "Not to be bought for now", as after a word to the SEC (ADR-024).
- **It can only stop a new buy.** It never causes a buy or a sale, changes no check and no score, and asks nothing of a holding. A name without news has no reason to wait.
- **A name whose own news did not all come this evening is not bought** ("Tonight's news could not be read, so buying waits."): a silent source must not look like a quiet day. Names are asked about in groups of 50. A
  group that fails, has the wrong shape or is cut off at the page limit is asked about again in two halves, and what is still missing once more later in the evening. Only the names still missing then wait; when nobody's news
  came, all do. The next evening goes back for each name to its own last good reading. A share whose ticker Alpaca refuses waits alone. A story that can't
  be read is missing for the names it is filed under. Not one story about fifty shares or more, whatever there is about coins, is a silent source and no quiet day: on the quietest day counted, 27 Dec 2026, 88 of the pool's 286 shares were in public headlines.
- **A name that is new has its headlines of the last ten days read first**, ten names at a time, in steps of their own; shares that came to the list later are asked about first and each alone. It takes five minutes an evening at most. Where that fails, only a share that came to the list later waits; it is asked for again the next evening. A
  name that left the list and comes back is read again. Every story is stored with each name it is filed under that was ever on the list, whoever was asked about: so a new version of it never loses a name for us. What doesn't fit into the five minutes goes on the next evening, which begins at another name.
- **It lasts a few days**, by topic (`NO_BUY_DAYS_AFTER_NEWS` in `config/trading.json`): 10 for bankruptcy and accounts, 5 for fraud and delisting, 3 for a halt, a recall and an investigation. The story's own London day
  is the first. The days are a judgement and not a measured best.
- **Every outlet counts here**, also one that is not on the list of trusted newsrooms. The list keeps good news from causing a trade; a brake can't cause one, and a wrong stop costs one missed buy.
- A headline counts for the companies it names. Alpaca files one story under many names, and only ours are stored, so the filing alone says little. The everyday names of
  `config/entities.json` count beside the one on the list. A company that a headline calls by yet another name is missed.
- A question, a law firm looking for clients, and a matter that has ended stop nothing. What is over frees only its own part of the headline. A later version of a story takes the place of the one before. A story whose time can't be read is left out, alone.
- It is asked when the evening decides who may be bought, when a proposal is made, and at approve and confirm. **Headlines are fetched by the evening run alone.** So approve and confirm catch one that was stored since the
  proposal was made, and not one of the next morning. The Owner finds the headlines of the last three days on Market news, so the headline of a longer stop may no longer be there.
- **Measured before use** on 311,252 public headlines of three days (GDELT's raw files, 16, 17 and 29 Dec 2026): between 7 and 11 of about 300 companies a day would have been stopped, most of them for a real recall or a
  real investigation. Measured again on the same files on 1 Jan 2027, with the everyday names and a wider list of wordings: 8, 11 and 10 of the pool's 286 shares a day. Because a
  stop lasts, more stand stopped at once: over ten days (8 to 17 Dec 2026) at most 22 of the 286, or 7.7%, most of them for a recall or an investigation. How often it stops something in the app is counted in the note of the step `candidates` ("3 not to be bought: a grave headline").
