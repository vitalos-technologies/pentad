# ADR-033: The Owner can change three limits in the app

Status: accepted, 31 Dec 2026, by the Owner: "Risk limits ... This should be editable". Built in two parts:

- **First (2 Jan 2027): the Owner's choice is kept, and isn't in force.** The screen takes a change, by rules 1 to 3, 5 and 6, and the database keeps it. Nothing that
  proposes, checks or buys reads it, and neither does the AI's budget: all of them go by `config/trading.json`, as before. So the practice evenings go on counting. The
  screen says which value is in force, and the question before a change says that it isn't yet, also for a lower one.
- **Second, after the tenth practice evening: the choice counts.** Rules 4 and 7 to 12. An AI budget above $6 a day counts only once the
  monthly end of $200 is built too (rule 1): $6 can't reach it in any month, and more can. Until then no screen says that any of it has happened.
  Before the gate reads the limits, a loss day has to carry a time that isn't before a change written meanwhile, or that limit couldn't be read from then on (rule 15).

The Owner was asked on 2 January 2027 about the record of the changes on the live database, and that raising a limit needs the passkey, and said yes, as the Planner reports.
That loosens no limit by itself.

**Context.** The limits stand in `config/trading.json`, so changing one takes a commit. They are part of the rules' fingerprint, which every evening stores.

**Decision.** Maximum position, daily loss limit and AI budget can be changed under Settings, Risk limits (screen 65).

| Limit | From | To | Step | Today |
| --- | --- | --- | --- | --- |
| Maximum position | 2% | 20% | 1% | 10% |
| Daily loss limit | 0.5% | 5% | 0.5% | 2% |
| AI budget | $1 a day | $15 a day | $1 | $6 |

**Who and how far**

1. **The ends are code.** The Worker refuses a value beyond them, whoever sends it. They change only with a commit and an ADR. Above every daily AI budget stands a
   monthly end of $200, the Owner's own sentence (ADR-027): once it is reached there are no more calls that month.
2. **Only the Owner's tap changes a limit.** No agent, job or session can. Every change is a row of its own that is never edited or deleted: who, when, from, to.
   The database itself refuses a row that raises a limit without the passkey's proof for exactly that limit and value.
3. The stop-loss, the number of new trades a day and automatic approval can't be changed here.

**When it counts**

4. **Lowering counts at once.** A confirm that is on its way in that moment fails, because what it rests on has changed.
5. **Raising asks for the passkey** and counts from the next evening's run, and no sooner than 12 hours later, so that a raise at 21:10 isn't in force at 21:15.
6. **No raising** while trading is stopped, nor on a day on which the daily loss limit was reached. A raise that still waits falls away when trading is stopped, when the loss
   limit is reached, or when the same limit is lowered meanwhile.

**What it counts for**

7. **The gate reads the limits in force** when a buy is proposed and again when it is approved, and the stricter of the two counts, limit by limit. A proposal that no longer fits
   fails with its reason and is never made smaller. A sale isn't measured by these limits.
8. A lower maximum position leaves what is held as it is and refuses only new buys. The size the evening proposes follows it, or nearly every proposal would be refused.
   An open buy at the broker isn't cancelled by itself: the question before the change names it, with the way to cancel it.
9. A daily loss limit below today's loss stops buying within 15 minutes while New York is open and cancels open buys, until the next day's evening has finished. Raising it again
   doesn't undo that. The question before the change says so.
10. Limits that can't be read refuse every buy.
11. Every screen that names a limit, Help included, names the one in force and not the file's. An evening stores the ones it used.

**It is a change of the rules**

12. During the ten practice evenings the row starts again at 1. During the paper trial a new segment begins (ADR-009). The question before the change says so. The same values
    as before leave the fingerprint of the rules as it was.

**How it is kept** (migration 0025)

13. `limit_changes` is a table of the journal. Each limit has one chain of rows in each mode: it begins at the file's value, and every row begins at the value before it. A value
    chosen for paper never counts for live, which begins at the file's values again.
14. A raise that fell away gets a row of its own, written with the next change. The reader (`limitsAt` in `packages/core/src/limits.ts`) doesn't wait for that row: it works out from the
    stops and the loss days themselves that the raise never counted. Once a raise has counted, no row can take it back; lowering can.
15. Rows that don't fit together give no value, and never the file's.
16. The database can't see every loss day, so the Worker holds "no raise on a day over the daily loss limit", and a sign-in of at most a day for a raise (SEC-010).
17. `runs.limits_json` is there for rule 11 and is empty until the second part writes it.

**Consequences.** The manager proposes 2% to 5% at a time, so a maximum position over 10% matters only for a name that is already held. An evening costs far less than the
AI budget, so raising that changes little.
