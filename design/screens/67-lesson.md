# 67 Lesson

Written by hand: ordered by the Owner on 31 December 2026; there is no mockup.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/learn.tsx`, `apps/web/src/learn/lessons/` |
| Route | `/learn/:lesson` |
| Bottom bar tab lit | Today |
| Data | none |
| Requirements | APP-292 |

## Purpose

One thing, understood in about 90 seconds.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Learn, the lesson's name, the mode pill | 50 Help |
| Steps | a bar with a part for each card | 66 Learn |
| Card | a picture with a title and at most two sentences; or something to move; or a question with three answers that says why, whichever was tapped | none |
| Next | one button. At a question it waits for an answer, right or wrong | 17 Review order |
| End | the mark with its new light, the one sentence to keep, the next lesson, and the article of Help that says more | 66 Learn |

## Rules

- Five or six cards, one of them "In Pentad", and a question at the end. The test in `apps/web/test/learn.test.tsx` counts cards and words.
- Prices in a picture are invented, and what Pentad does is taken from `apps/web/src/help/facts.ts`, so a changed limit changes the lesson.
