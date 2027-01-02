# ADR-041: A look at the balance at Alpaca, before the broker is connected

Status: accepted, 1 Jan 2027. The Owner: "The balance not showing", and asked for a yes to this look in a sentence of their own: "Yes, Pentad may read my Alpaca paper
balance and show it". It changes nothing about what Pentad may trade, spend or decide, and it does not connect the broker.

**Context.** Pentad's value is Alpaca's answer about its account, read by the broker's part each evening. That part stays locked until the report of Phase 4 is answered
(ADR-020), so on real data Today has no value: a dash. The Owner has a paper account at Alpaca with practice money in it, and expects to see it.

**Decision.**

1. One file, `services/worker/src/routes/paper-balance.ts`, asks one fixed address with one GET and takes three things from the answer: the value, the cash, and the
   time. It answers only for an account in dollars whose number begins with PA, as Alpaca's paper accounts do. The number itself never leaves the function.
2. It stands apart from `broker/`: it takes nothing from there, and nothing there takes it. The lock on the broker stays as it is.
3. Nothing of it is stored but that a call was made: no row in `equity_snapshots` or `orders`, nothing in R2, nothing on the phone. So the evenings of the
   trial still find an account that never had a broker, and no figure of Pentad's rests on it.
4. Today shows it where the value will stand, with "Alpaca paper account" and the time. Behind the "i" it says that this is Alpaca's practice money, not connected
   for orders, and no result of Pentad's. "Hide amounts" hides it too. There is no return beside it and no line of it.
5. No answer is said as such. A zero or an older figure never stands in its place.
6. It is asked at most every five minutes and 200 times a day, never from 20:45 to 23:00 in London or while an evening run has no end.
7. As soon as there is a value of Pentad's own, it is neither asked nor shown. The change that opens the broker takes this file away.

**How it is held.** `services/worker/test/paper-balance.test.ts` for the points above; `scripts/test/paper-balance.test.mjs` holds that no other file asks that address,
that only the list of routes takes this one, and that it has nothing of `broker/` and writes nothing (SEC-005).

**Alternatives.** Opening the broker's own reading part early: refused, because one stored value would end the trial's run of evenings and because a lock that is opened
a little is no lock. Typing the balance in by hand: refused, because it would be wrong the next day.
