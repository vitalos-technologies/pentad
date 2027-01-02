# ADR-037: The Intelligence Engine

**Status:** accepted, 31 December 2026 (the Owner: "Approved for immediate implementation", Pentad V3; seven days at most, £0 for data, within the AI budget there is).

**Context.** Sentiment has no reading: Alpaca's news may not go to an AI (30 December), and no paid source is wanted. The Owner wants an engine that says what happens around a
name, why it matters, what changed and how the market took it, from sources that are free and allowed, visible all over the app, and measured beside the portfolio there is.

**Decision**

1. **Beside the daily run, not in it.** The engine has crons, tables (`intel_*`) and settings (`config/intelligence.json`) of its own, and its turns run in the
   Workflow that is there for practice runs, never in the evening's. It reads what the daily run stored and changes
   nothing of it. When it fails, the evening goes on; when the evening fails, the engine goes on. The practice evenings and the trial stay as they were registered (ADR-009, ADR-020).
2. **No vote in the portfolio there is.** Sentiment stays as it is in portfolio A. A second portfolio, B, is kept on paper inside Pentad, with the same names, day, cash, costs, limits and risk
   gate; its manager also gets the engine's readings. A is played the same way beside it, so that the two differ in one thing only. Neither places an order anywhere.
   Giving the engine a vote in A is the Owner's decision, after the comparison.
3. **What may go where is written in one register** (`config/intel-sources.json`): use, storing, AI, how long, credit. Code reads it: an item whose source doesn't say yes to AI can't get on a sheet.
   - Alpaca's news: never on a sheet, as before. Plain code may read it for the Owner's own screens.
   - GDELT: its figures (tone, themes, sites, times, addresses) yes. A publisher's headline is read by code while a file goes through, to find the name and the kind of event, and is not stored,
     not shown and not sent. The app writes its own line and links to the story.
   - SEC filings, their text too, and the pages of the Federal Reserve, the Treasury, the Bureau of Labor Statistics and the Bureau of Economic Analysis: yes. This changes ADR-024, "no text of a
     filing is ever used", for the engine alone. Fundamentals, the manager of A and the stop after grave filings keep to item numbers.
4. (Changed by ADR-044: the analyst picks, and code writes.) **Code counts, the model explains.** Every score is worked out by code from stored rows, with its parts and its evidence. The analyst (Claude) gets a sheet of numbered items and writes short
   statements. Each names the items it rests on and says what it is: a fact, something worked out, its own reading, unconfirmed, or a gap. A statement with a figure, a name, a day or a word that
   isn't in its items is dropped and counted, never mended. This widens ADR-021 for the analyst's page alone: portfolio B's manager gets the figures and lines that code wrote, never the
   analyst's sentences, so what a planted filing says can't travel on.
5. **No reading is not neutral.** Too little evidence says "No reading". A share price's own moves are shown beside the reading and are no part of it, because Technicals counts them already; what
   Fundamentals reads of a filing isn't counted twice either.
6. **Weights are ours.** They are written in `docs/36-intelligence.md`, chosen by judgement and not proven. "Confidence" says how much evidence there is, how fresh it is and whether it agrees. It isn't a
   probability, and the app says so.
7. **Money.** The engine may use $2.00 of the $6.00 a day (`INTEL_AI_DAILY_USD`), and never what the evening run needs. An unchanged sheet is not sent again.

**Consequences.** Three more timers, about 100 more file reads a day, about 18,000 more rows a day (11 MB with the hourly readings, measured). The analyst can still be wrong in its own words; the app marks its readings as such. Whether any of it
helps a decision is not known until the comparison has run for months, and the app says that too.
