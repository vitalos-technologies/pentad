# ADR-029: Less text than the mockup

Status: accepted, 30 Dec 2026, by the Owner: "I noticed there are text too many on the app", and then "even some of the mockups have too many,
just find a way to reduce without reducing the quality of the app". It changes nothing about what Pentad may trade, spend or decide.

**Context.** On the sample the 20 screens had at most 21 words more than their mockups. The words had gathered where the sample does not go: the cards,
notices and explanations of real data, on Agents most of all. And some of the mockups explain more than somebody who knows the app wants to read.

**Decision.** For the amount of text this goes before ADR-010; look, colours, layout and navigation stay the mockup's.

1. **A screen shows names, figures, states and buttons.** A sentence stays only if somebody would do something wrong without it.
2. **What explains stands behind one small "i"**, the same part on every screen (`apps/web/src/components/short.tsx`). It opens under its line on a tap.
   Nothing is lost: each text that went is one tap away, or stands on the screen it belongs to. A button is never behind an "i".
3. **A notice is one short line and what can be done about it.**
4. **A thing is said once.** The day of the prices stands beside the heading of a list, and under a price only where it differs (APP-017).
5. **In sight without a tap, always:** the mode; "Sample data"; that trading is stopped, and why; a holding without a stop-loss; a difference with
   the broker, what only the Owner can end at Alpaca, and that shares whose number changed get no new stop-loss by themselves; a loss; what is missing or not known; when prices and
   figures are from; "A fill is not guaranteed."; "No real money moves."; that a practice evening has nothing to approve; that the recovery code
   is shown only once; a passkey reset that is running, of what happened to the passkeys the newest of each kind; anything that waits for the Owner.
6. **Of several things that are not normal the worst is the one in sight:** a stop-loss, a difference with Alpaca and an order without an answer come before the rest.

**How it is held.**

- `apps/web/test/words.test.tsx` counts the words of every screen, as it usually looks, in its other states, and in those that real data brings
  before a broker is connected and when something is wrong. Each screen has its own limit there. A screen from 21 to 50 gets its limit with its own pull request.
- `make design-check` compares with the mockup as before, with the same tolerance and pass mark. The texts that went are listed one by one in
  `scripts/design_check.mjs` (`TAKEN_OUT`), and one that comes back is a miss; the texts that stand elsewhere since a
  line went are listed by name, each with by how much (`SHIFTED`). Where a line went no hole stays: its room is shared out between the rows and the
  headings around it while everything stays within the tolerance (Agents, Risk review),
  and else what stood below moves up (Proposals, Order status).

**How a screen is built with it.** `components/short.tsx` has both parts. `<Short line="..." more={<p>...</p>} look="c-amber" />` is a line with its "i";
without `more` it is a line alone. `<More about="the limits"><p>...</p></More>` is the "i" alone, for a heading. A button never goes into either. In a
test, `openMore()` of `apps/web/test/open-more.ts` opens every "i"; what has to be in sight is asserted before it. Then the screen gets its line in
`MOST` of `words.test.tsx`: words as it usually looks, words in any other state, and words in one text, each what it needs and no more.

**Consequences.** `design/reference/` stays the copy of the mockup, with all of its words. A sentence that a check asks for from now on goes behind the "i",
unless point 5 names it. Passkeys, the broker's details and those of the limits stay on Agents, behind their row or an "i", until the screens 45, 44 and 37 are there.

**To do after the first batch.** The Daily run picks what stays in sight by the words of the Worker's sentences (`apps/web/src/missing.ts`), and a test holds the two
together. Better is one place in `packages/shared` with each sentence and its rank, which both use.
