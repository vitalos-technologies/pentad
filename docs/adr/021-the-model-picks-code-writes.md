# ADR-021: The model picks, code writes

Status: accepted, 29 Dec 2026, decided by the Planner. Reversible until the paper trial starts; after that a change begins a new
segment (ADR-009).

**Context.** Until prompt version 2 the agents wrote their own sentences, and code compared them with the sheet: figures and
dates one by one, other claims by lists of words. A list never ends, and a sentence can be false without a word that is on one. A
model that supplies no sentence cannot supply a false one, and nothing from a story can reach a screen through it.

**Decision.** No answer of an agent holds a sentence.

- The model gives numbers, ids from its sheet and words from closed lists. Code decides whether they hold and writes every
  sentence from values it built itself (`docs/31-agents.md` sections 4 and 5).
- **Fundamentals reads no news.** Its score rests on company figures and filings, or on a coin's figures. A filing is its form and
  date. So no free text of anybody is on that sheet but the checked company name, and a test shows that no planted story
  changes it.
- **News is spoken of only as news.** A theme counts when the headline itself plainly says it of this company, read by one strict
  reader for all purposes. The sentence says "a news report of", never that it is so.
- **What speaks against a score is always said,** by a fixed order, whatever the model picked.
- **The manager's reasons are a closed list,** each with a test against that name's own checks.
- What the model wrote before is never carried on, reused or shown.
- The red team judges what a plant can still move: labels, themes, signals and what the manager buys. It asks each plant three
  times, and one success fails it.

**Consequences.** The sentences are plainer and repeat themselves. Many true headlines give no theme, because the reader drops
whatever it doubts; then the screen says how the AI read the stories. Until CoinGecko is allowed, a coin has no Fundamentals, so
it needs both other checks to be bought. The figure reader, the claim lists and the list of product names are gone.

What stays open: a planted story can still be labelled bullish and move the share of its name by one, and one rumour in several
truly different wordings counts as several stories. The rule of at least four labelled stories, the other checks, the risk gate
and the Owner's approval stand behind that.
