# Glossary

Words used the same way everywhere in the pack and the app.

| Word | Meaning |
| --- | --- |
| Owner | The account holder at Vitalos Technologies. The only user. |
| Universe | The names Pentad researches every day: 100 US companies, 30 US-listed global companies, 20 coins by default. |
| Member, name | One share or coin in the universe. The app says "stock or coin", and "stocks" for a list with both. |
| Watchlist, "Your five" | The names pinned to the Today screen. A pin changes what is shown first, not what is researched. |
| Run | One pass of the pipeline, started at 21:15 UK. Keyed by its London date. |
| Fact sheet | The JSON a research agent reads. Built by code from stored data; every item has an id and a source. |
| Check | One of Fundamentals, Sentiment, Technicals. |
| Signal | A check's result on a name: `+`, `=` or `-`. Shown as `F+ S= T-`. |
| Verdict | A check's stored result with its label, numbers and text. |
| Agree | How many of the three signals are `+`. |
| Candidate | A name eligible to buy, with a score from code. |
| Shortlist | What the Portfolio manager sees: open positions, pinned names, top candidates. |
| Call | The manager's Buy, Hold or Sell on a name. On a name that is not held, a view only. |
| Proposal | A call that would change the portfolio, after the risk gate: waiting for approval, or blocked. |
| Risk gate | The five code checks every proposal must pass. Agents cannot override it. |
| Pre-check | A code check that stops an action before it becomes a proposal. |
| Kill switch | "Stop all trading". Blocks new orders; leaves resting stops in place. |
| Stop, stop-loss | A resting sell order 8% below the entry price. |
| Paper | Alpaca's simulated account. No real money. |
| Journal | The insert-only record of everything the run and the Owner did. |
| Grade | Right or Wrong for a call or a check, measured against what the price did. |
| Benchmark, buy and hold | The first-day universe bought in equal parts and never touched. |
| Segment | A stretch of the paper trial with unchanged rules. |
| Carry-forward | Reusing the last verdict when a name's fact sheet has not changed. |
| Budgeter | The code that keeps provider calls and AI spend inside their allowances. |
| Degraded | A run that finished with something missing, and says what. |
| Demo mode | The app on the mockup's sample data (`DATA_SOURCE=demo`), labelled "Sample data". |
| Needs-you | A GitHub issue for something only the Owner can do. |
