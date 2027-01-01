# ADR-043: A second look a day

Status: proposed, 1 Jan 2027. The Owner asked for it: "Since it is for claude to analyse the market, let's do it twice a day, select the best time." Nothing of it
comes before the ten practice evenings are over (11 Jan 2027).

**Context.** At 13:45 London, before New York opens, little is new to what the evening decides on. Technicals reads closes, and the last one is the evening's.
Sentiment isn't used while no news source counts (ADR-023). Fundamentals moves when a 10-Q or 10-K was filed; results of the morning come as an 8-K, whose figures
aren't read. Headlines and 8-Ks can only keep a buy from being made, and that needs no model. Counted on SEC's public times for 57 large companies: a really new filing since the
evening for 4% of them on quiet days and for 7% in the season of results.

**Decision.**

1. **First a second analysis, without a decision.** From 12 January the analyst of the Intelligence Engine (ADR-037) writes its market brief a second time, 45 minutes before New York
   opens, with what has changed since the evening beside it. It proposes nothing. It needs no table and is no change of the trial's rules.
2. **A second run that decides comes later:** when a news source counts as a check, and after a rehearsal.
3. **The paper trial begins with one run a day.** The second run rehearses beside it for ten trading days as practice: nothing of it can be approved, and it is in no figure of the
   trial. Then its rules are written down, the Owner says yes, and a new segment begins (ADR-009). Results of one and of two runs a day are never added up.

**How the second run would work**

4. Its time is New York's: it begins 45 minutes before the opening, only on days New York trades. In London that is 13:45, and 12:45 in the weeks when only one of the two has
   changed its clocks. What isn't published 20 minutes before the opening publishes nothing: the watch of the stop-losses needs that time.
5. It is a run of its own kind, `midday`, with an id of its own, and every place that asks for the daily run says whether it means this one too. A stop of buying after the daily
   loss limit lasts until the evening. Which run is newer goes by its start, not by its date.
6. The manager is asked only when a check, a price rule or the portfolio has changed. Its sheet says how many new buys the day has left. Code takes out names with a waiting
   proposal or an open order.
7. Proposals of the evening that still wait are replaced when it publishes, and stay when it fails. An order that was confirmed stays; when the second look no longer says Buy, the Owner
   is told, with the way to cancel. Its own proposals end at New York's close.
8. Both runs share the day's limits and its AI budget. Calls are graded as now, from the next opening, and carry their run's kind.

**Why not inside New York's day,** such as 16:30 London: one unfinished day hardly moves 200 closes, the guard against names that rose too fast would need a rule for such a day, and grading, the
fill model and the replay count from the next opening. To be looked at again when news counts.

**Open.** What happens to a confirmed buy that the second look no longer wants is the Owner's to decide before point 2 is built. The Engine and deploys need a second quiet time; the bound
on calls to the SEC (`docs/60-capacity-and-budgets.md`) has to be set anew; and whether the run and the watch of the stops fit into Alpaca's calls a minute has to be measured.
