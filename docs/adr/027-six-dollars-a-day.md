# ADR-027: Claude may cost up to $6 a day, and a dearer model has to earn its place

Status: accepted by the Owner, 30 Dec 2026: "Yes, raise Pentad's AI cap to $6 a day, up to $200 a month, for Claude only."

**Context.** The hard cap was $1.00 a day while an evening costs about $0.20. That leaves no room to give the harder work to a stronger model. The Owner allows up to
$200 a month for Claude.

**Decision.**

- `AI_DAILY_BUDGET_USD` is 6.00. In a month of 31 days that is $186 at most, and the test runs, which have limits of their own, fit into the rest. The code still makes no
  call that would cross the cap (OPS-040). The limit at Anthropic itself is higher, by the Owner's choice of 30 Dec 2026: it is the outer net, should
  our own count ever fail. What keeps Claude inside the $200 is Pentad's own stop.
- `AI_DAILY_TELL_USD` stays at 1.00. An evening that costs more is told on Agents, and after three evenings by an issue; nothing is stopped. So an evening that became many times dearer than
  today's doesn't go unnoticed for weeks. If a dearer model is taken, the line moves with it.
- It is for Claude alone. No data plan, no posts from X and no other upgrade is covered by it.
- **More room is no reason to spend it.** The models stay as they are until a comparison is done. It sets a stronger model for the manager and for the two research agents
  beside today's, on the same stored sheets and planted stories. What decides, written down before it runs: planted stories resisted, answers the validator refuses, labels that agree with a
  set labelled by hand without knowing the model, and the cost of an evening. Better trades don't count: a few evenings can't show them.
- A dearer model that isn't measurably better in one of the first three and no worse in the others isn't taken. A change of model after the paper trial has begun is a change of
  what the trial measures (`docs/55-evaluation-protocol.md`), so the comparison comes before it.
- `gates/phase-3.yaml` keeps its limit of $1.00 for a dry run with today's models. If a dearer model is taken, that limit is asked for by itself.

**Consequences.** A fault that asks the model too often can cost six times as much in one day as before, and the eighth condition for live trading (`docs/55-evaluation-protocol.md`) now passes up to $6 a
day. What limits it: the cap, the line at $1.00 that tells, and the limit at Anthropic.
