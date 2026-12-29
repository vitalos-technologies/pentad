# ADR-011: Agents have no tools; code builds every fact sheet

Status: accepted, 29 Dec 2026.

**Context.** The Owner asked where the research agents get their data. An agent that browses or calls services can be
steered by what it reads, can invent figures, and is hard to audit. Its output ends near an order button.

**Decision.** Agents fetch nothing. Code fetches from named sources, stores the raw payloads, and builds a fact sheet
whose every item has an id, a source and a date. The agent returns JSON against a schema; a validator rejects any
figure, ticker or date that is not on the sheet. The manager sees only validated outputs.

**Consequences.** Every sentence the Owner reads can be traced to stored data. The agents are cheaper (short inputs)
and safer (no actions). They cannot discover something that is not on the sheet; improving coverage means improving
the sheet builder, which is ordinary code with tests.
