# 50 Help and glossary, 51 Help topic, 52 Help article

Written by hand: these screens have no mockup (ADR-026). They are made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of them are for the branch `claude/screens`, `50-help/`, `51-help-topic/` and `52-help-article/` |
| Code | `apps/web/src/screens/help.tsx`; the articles in `apps/web/src/help/texts/`, the glossary in `apps/web/src/help/words.ts` |
| Route | `/help`, `/help/:topic`, `/help/:topic/:article` |
| Bottom bar tab lit | Today |
| Data | none: everything is in the app. The phone keeps which articles were read |
| Requirements | APP-250 |

## Purpose

Somebody who has never seen Pentad learns it here in order: get in, set it up, the first evening, a verdict, a trade, an order, the money, the
market, safety, the results and the limits. Somebody who has a question finds the answer by one word.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| 50: header | back to Menu, "Help and glossary", the mode pill | 12 Notifications |
| 50: search | finds articles and words of the glossary while typing; the results take the place of what is below | 05 Discover |
| 50: start here | the first article that was not read; "Read on" from the second | 01 Today, the proposal card |
| 50: step by step | the stages, numbered, each with how many of its articles were read; a tick when all were | 02 Menu |
| 50: glossary | leads to every word, by letter | 03 Portfolio, the row to Order history |
| 51 | back to Help and glossary; the stage in one sentence, then its articles | |
| 52 | back to the topic; the sentence, the text, "Open ..." where the article is about a screen, and the next article | |

## How an article is written

- One question, one article, in the words of the app. At most 330 words. The sentence on top says what the reader knows afterwards.
- "You". Short sentences. No promise, no word of `scripts/banned_words.yaml`.
- No figure is typed. It comes from `apps/web/src/help/facts.ts`, which reads the settings that the engine reads.
- A name in bold (`**Stop trading**`) is one that the app shows, letter by letter. A test looks for it in the code.
- What is off is said to be off (`ON` in `facts.ts`): news, the figures of coins, the dates of company reports.
- An article about a screen that is not merged has `at`, its address, and shows by itself on the day the screen is there.
- Marks: `## ` a heading, `1. ` a step, `- ` a point, `| a | b` a row, `! ` a warning, `[[signals]]` a picture made of the app's own parts,
  `**a name in the app**`, `__a word that counts__`, `[words](an-article)` or `[words](/a-screen)`.

**Whoever changes a screen changes its article in the same pull request.** `apps/web/test/help.test.tsx` fails when a screen has no article,
when a button's name, a state of an order, a reason for a stop or a "not normal" part is not the app's any more, and when a figure differs.

## Rules

- What is typed is sent nowhere and is in no address and no history. It is there again on the way back, until the app is closed.
- An article counts as read when its end has been on the screen.
- Nothing about Alpaca's answers to us, about open security findings or about how a story could mislead an agent: this repository is public.

## States

- **Offline, signed out:** as always; the screens ask the Worker nothing.
- **Nothing found:** "Nothing found. Try a single word, such as “stop” or “passkey”."
- **An address that is no page:** "There is no such page in the help."

## Acceptance

- `apps/web/test/help.test.tsx` holds what it says, that it is so, and where it leads.
- `apps/web/test/new-screens.browser.mjs` opens the three at phone size like every later screen.
