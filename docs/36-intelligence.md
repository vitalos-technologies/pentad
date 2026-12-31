# The Intelligence Engine

What happens around each name, why it matters, what changed and how the market took it (ADR-037). Requirements INT-001 onwards belong to Phase 13. Figures in examples are invented.

## 1. The way through

```
every 15 minutes   gdelt     read the new file as a stream, keep the rows that match a name           -> intel_articles, intel_mentions
every hour         stories   put copies together, name the kind of event, count for the baselines      -> intel_stories, intel_counts
                   readings  work out what changed; keep a snapshot only where something did           -> intel_readings, intel_findings
                   analyst   ask Claude about names whose evidence changed, most important first       -> intel_reports
                   alerts    tell the Owner what passed his level, once                                -> notifications
three times a day  sec       Form 4, and 8-K and 6-K with their press release                          -> intel_insiders, intel_events
                   macro     Fear and Greed, Treasury yields, Fed, BLS and BEA releases and days       -> intel_moods, intel_macro
after the evening  review    the whole list once, the day's summary, portfolio A and B                 -> intel_reports, intel_shadow
```

- **INT-001** · P13 · Each job has an id made of its name and its slot. The same slot twice changes nothing; a slot that was missed is made up for, oldest first, up to 24 hours back.
- **INT-002** · P13 · A source that fails is tried again with growing gaps, writes its failure in `intel_fetches`, and stops no other job.
- **INT-003** · P13 · Everything read from outside is data. No text from outside is ever put where instructions stand.
- **INT-004** · P13 · Nothing the engine does changes a row, a call, a proposal or an order of the daily run, and a test holds the list of tables it writes.

## 2. Sources and the register

`config/intel-sources.json` has for each source: id, name, link, what it may be used for, storing, AI, how long it is kept, the credit and where it stands, and the day its terms were read.
Code adds from `intel_fetches`: last good answer, share of good answers in seven days, items in 24 hours, state (`ok`, `late`, `down`, `off`).

- **INT-010** · P13 · An item whose source isn't `ai: yes` in the register can't be put on an analyst's sheet; a test tries it with every source that isn't.
- **INT-011** · P13 · No headline from a GDELT file is stored, logged, shown or sent.
- **INT-012** · P13 · The credit a source asks for stands where its figures are shown.

### How they are read

A turn is started by a cron at 7, 22, 37 and 52 minutes past each hour, with live data only (`services/worker/src/intel/`). It runs in the Workflow of the practice runs, `pentad-replay`, under ids that
begin with `intel-`: a deploy may change a Workflow and not make one (KICKOFF.md). A turn does what is due and not done yet, within 13 minutes, and writes one row a
try into `intel_fetches`. A slot that failed is left alone for 15 minutes, then twice as long each time, up to six hours. From 20:45 to 23:00 London, and while an evening run is still at work, nothing is asked; a turn that is
under way stops between two steps, and the next one goes on. A source that gives no answer to four tries is left to the next turn with all it still has to give, so that the ones after it have their time.
A download that breaks off is asked for again at once; an answer with nothing in it is a failure and never a reading.

| Source in `intel_fetches` | What is asked | Slots | Gives |
| --- | --- | --- | --- |
| `gdelt` | `gdeltv2/<time>.gkg.csv.zip`, the English file | each quarter of an hour, up to 24 hours back, eight a turn | `intel_articles`, `intel_mentions`; one file a slot in R2, `intel/gdelt/yyyy/mm/dd/<time>.jsonl.gz`, with every theme and organisation of the rows kept. A row with a title over 1,000 characters is left out and counted |
| `sec` | below | below | `intel_insiders`, `intel_events`; one file a filing in R2, `intel/filings/<accession>.json.gz` |
| `fear_greed` | alternative.me, 31 days | 07:10, 15:10 and 19:30 London, like all below | `intel_moods` |
| `treasury` | the par yields of the year as CSV | | `us_yield_3m`, `2y`, `10y`, `30y` |
| `fed` | the RSS of press releases on monetary policy; the days of meetings are those in `config/economic-events.json` | | `fed_release` (news), `fed_decision` (due) |
| `bls` | the public API without a key, three series | | `us_cpi`, `us_payrolls`, `us_unemployment`, counted from when we had them, because no time comes with them |
| `bea` | the RSS of releases, which names the next day of each | | `us_gdp` with its figure, `us_pce` and `us_trade` without one, and the days ahead |
| `fred` | nothing: the days the evening run stored | | the days ahead of `us_cpi` and `us_jobs` |

**Days ahead** (`intel_macro`, `state` `due`) are one answer for each source, stored whole again when any of it changed. So a reader takes each source's newest answer (`daysAheadAsOf` in `storage/intel.ts`); reading all rows shows
days that were moved.

**The SEC's filings.** Which are new comes from four places, the cheapest for each hour:

1. `index:<day>`, from 09:00 London the day after: SEC's own list of everything filed that day (`daily-index`, `master.<day>.idx`). Two calls find every Form 4, 8-K and 6-K of our companies, so nothing is missed. The same way
   reads the 90 days before the engine began, the newest first, as far as each day's calls allow.
2. `lists:<day>`, 15:45 London on weekdays: each company's own list, one call each, for what was filed before New York opened. One that doesn't come is counted in the note; the slot is tried again only when most didn't
   come, because each try costs a call a company. A filing that doesn't open here is read from the next `index`.
3. `joined:<day>`, 12:00 London on weekdays: the own lists of names that came to our list in the last 14 days, for their filings of the days before: 90 days of Form 4, 30 of 8-K and 6-K. The days read by `index` were read without
   them. Names of the very first list are not asked for here.
4. `evening:<day>`, from 23:00 London: the 8-K and 6-K filings the evening run has just stored. No list is asked for.

An 8-K whose numbers aren't known yet is not opened by `lists`, `joined` or `evening`, because it would be marked as read with no event; `index` opens it once the company's own list was asked. A filing that SEC refuses alone (403)
is left out and counted like one that isn't there; three in a row mean that SEC refuses us, and the slot is tried again.

Each filing is one call, for the whole submission, and is read as it comes in: of an 8-K or 6-K its own page and its first exhibit 99, of a Form 4 its XML. The exhibits after those are never waited for. At most 1,000,000 characters of a document are looked at. `<accession>.json.gz`
holds `page` (at most 8,000 characters, from the first item on, without signatures) and `release` (at most 16,000), or a Form 4's `lines`; it is also the mark that the filing was read. What an 8-K's number says of kind, direction,
weight and length is the closed table `config/intel-events.json`; the direction is 0 wherever the number alone doesn't tell, a 6-K always. An amended form adds no second event. No model is asked.

A trade that a Form 4 and its amendment (4/A) both tell counts once. The one that is read first stands, and of the other only what that person had not told of that day and kind of trade is added. For the days before the engine began,
which are read newest first, that is the amended form; later on it is the form as it was first filed.

**SEC's day is shared.** 5,000 calls a day are allowed; the evening may need 3,800 and builds of the list 1,000. The engine makes at most 600 of its own. Before the evening it asks nothing once 700 calls were made that day by anybody,
after the evening not beyond 4,900 (`config/intelligence.json`). Days older than a week are read only while 250 of its calls are left for what is new.

**The past.** The first turn on live data starts a second instance, `intel-past-1`, which reads GDELT's files of the 30 days before, four a step, the newest first, and waits through the evenings. It is done when
every file was read or is not there (404). If a file failed for another reason (one that came and can't be read is tried three times), or GDELT gave nothing for twelve files in a row, it ends as not done, and a later try (`intel-past-2` and so on) asks only for the files that are missing. A try that was cut off is written down as failed by the next turn, with a line in the log.

**Known limits.** GDELT's files are read once and only the rows about our names are kept, so a name that joins later has no news from before it joined, and what is usual for it is known only after its first days. A company that comes back
under another symbol keeps its earlier filings under the old one.

**Left out, and why.** BEA's calendar file holds only the days of 2025. The BLS's calendar page refuses machines, so its days come from FRED.
GDELT's file of translated articles waits until the English one is measured.

**Not seen yet.** SEC's files and the BLS's figures could not be read from the build machine: the readers were written from their documentation and tested on made-up files. The first day in production shows whether they hold;
`intel_fetches` says so.

## 3. Who is it about

`config/entities.json` holds for each name in the pool: legal and trading names, former names, ticker forms, products, subsidiaries, people in charge, competitors, industry, words that must stand beside an
ambiguous name, and words that rule it out. `packages/core/src/intel/` has the matcher, without any I/O.

The confidence starts from what was found (a ticker, a full name, a name, a product) and falls the later the name stands in the headline and when GDELT doesn't list it among the
organisations: on the marked lists such names were passing mentions far more often. Set aside, too, are names in a row of three or more, a bank's or broker's word on somebody else or its dealings
in their shares, and names after "like", "former" or "rival". When in doubt a match is set aside: being right comes before finding more.

The names in the file were written by hand. With every file the engine compares them with the pool's own names (`checkNames`); a symbol whose name doesn't fit is set aside until it is put right,
and the number is shown under Sources.

- **INT-020** · P13 · A match has a confidence from 0 to 100 and says what it rests on. From 80 it counts, from 50 to 79 it is set aside and counted as such, below that it is no match.
- **INT-021** · P13 · On a sample marked twice, by readers who don't know the rules or what they gave, at least 95% of the matches that count are right. Share found and names covered are reported beside it.
- **INT-022** · P13 · Copies of a story on many sites are one story. Its strength is the number of independent sites, where sites of one owner count once.
- **INT-023** · P13 · A story older than 72 hours when it comes in, or dated in the future, counts for nothing.

## 4. The readings

Each is a row with value, scale, direction, freshness, parts and evidence, and the version of the sum it came from. Too little evidence: `value` null and the reason.

| Reading | Scale | From |
| --- | --- | --- |
| `news` News sentiment | -100 to +100 | direction of each story by its kind of event, or else its tone against the name's own 30 days; weight by sites, by the site's standing and by age, halved each 24 hours; at least 3 stories |
| `momentum` News momentum | times usual | stories in 24 hours against the median day of the 30 before; also 1 h, 6 h and 7 days; at least 10 days known |
| `insiders` Insider confidence | -100 to +100 | open-market trades of 90 days that no plan had set, by number of people, by value and against what they held; awards, options, tax and gifts count for nothing |
| `events` Event outlook | -100 to +100 | company events of 30 days: direction x weight (1 to 3), fading over the event's own length |
| `reaction` Market reaction | -100 to +100 | the move since the newest event against the sector's, in the name's own usual daily moves; volume beside it. Shown, no part of the overall reading |
| `sector` Sector sentiment | -100 to +100 | median of the members' news and events, at least 3 members |
| `macro` Exposure | low, moderate, high | the sector's written sensitivities against what is due in 7 days or came in 3. Marked "inferred" |
| `risk` Emerging risk | low to critical | the triggers that are on, listed by name |
| `opportunity` Opportunity | 0 to 100 | the triggers that are on, with the counterarguments |
| `overall` Overall reading | -100 to +100 | news, insiders, events and, at half weight, sector; those without a reading are left out and the rest scaled |
| `confidence` Evidence | 0 to 100 | how many sources speak, how fresh, how far they agree. Not a probability |

Direction: `improving`, `stable`, `deteriorating`, `mixed`, against the reading 3 days before. Freshness by the newest evidence: `live` under 1 hour, `recent` under 24, `ageing` under 72, `stale` beyond, `unavailable`.

- **INT-030** · P13 · Every reading can be worked out again from the stored rows it names, as of its time, and a replay that reads later rows fails its test.
- **INT-031** · P13 · A reading without enough evidence says so. It is never zero, and nothing downstream takes it for zero.
- **INT-032** · P13 · The move of a price is no part of `overall`, and what Fundamentals already counts isn't either; a test names both.
- **INT-033** · P13 · A risk or an opportunity names its triggers, what speaks against it and what would end it, and is closed with a reason.

## 5. The analyst

One sheet for a name: readings with their parts, stories by kind and sites, insider trades by role, events with the text of the filing, sector, days ahead, what changed since the last report. The answer: summary, what
changed, why it matters, for, against, risks, what is ahead, how the market took it, contradictions, what it means for a holding, what to watch, gaps. Each is a list of statements `{ kind, text, items }`.

- **INT-040** · P13 · A statement without items, or with a figure, a ticker, a name, a day or a banned word that its items don't have, is dropped and counted; when more than a third goes, the whole answer goes.
- **INT-041** · P13 · A name is asked about again only when its evidence changed: a new event, insider trade or story of weight, or a reading that moved by 15. Order: held, pinned, proposed, opportunities, the rest.
- **INT-042** · P13 · The engine's calls stop at `INTEL_AI_DAILY_USD`, and what the evening run needs is kept free under `AI_DAILY_BUDGET_USD`.

## 6. Portfolio A and portfolio B

- **INT-050** · P13 · Both begin on the same day with the same cash, take the same names, prices, costs and limits, pass the same risk gate, and buy at the next open. A's manager gets F and T; B's gets F, T and the readings.
- **INT-051** · P13 · The app shows both with the same measures (return after costs, deepest fall, swings, share of winners) and says from how many days, and that so few prove nothing.

## 7. In the app

One new place, **Intelligence**, in the menu under Markets. Screens 68 to 75: Intelligence (also the feed), a name's intelligence (also opened from the stock page), Sectors, Crypto, Opportunities and risks (also what it means for the
holdings), Sources, Scorecard, and a report. The calendar gets the economic days, Alert settings the new kinds.

- **INT-060** · P13 · Every figure on these screens comes from a stored row, with its time. On sample data each screen says so.
- **INT-061** · P13 · An alert says what happened, to which name, why it matters, when, and from where. The same finding tells once; its level, quiet hours and names are the Owner's to set.

## 8. The API

`packages/shared/schemas/intelligence.ts` holds the shapes.

| Route | Screen | Answer |
| --- | --- | --- |
| `GET /api/intelligence` | 68 `/intelligence` | `Intelligence` |
| `GET /api/intelligence/feed?before=` | 68, further down | `IntelFeed` |
| `GET /api/intelligence/assets/:symbol` | 69 `/intelligence/:symbol` | `AssetIntelligence` |
| `GET /api/intelligence/sectors` | 70 `/intelligence/sectors` | `IntelSectors` |
| `GET /api/intelligence/crypto` | 71 `/intelligence/crypto` | `IntelCrypto` |
| `GET /api/intelligence/findings` | 72 `/intelligence/findings` | `IntelFindings` |
| `GET /api/intelligence/sources` | 73 `/intelligence/sources` | `IntelSources` |
| `GET /api/intelligence/scorecard` | 74 `/intelligence/scorecard` | `IntelScorecard` |
| `GET /api/intelligence/reports/:id` | 75 `/intelligence/reports/:id` | the report with its name and time |
| `GET`, `PUT /api/intelligence/alerts` | Alert settings | `IntelAlerts` |
