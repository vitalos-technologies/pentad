# 77 Article

Written by hand: this screen has no mockup. It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/article.tsx`, `apps/web/src/components/cover.tsx`, `apps/web/src/components/article-graphics.tsx` |
| Route | `/news/:id` |
| Bottom bar tab lit | News |
| Data | `GET /api/articles/:id` |
| Requirements | APP-309 |

## Purpose

One article of Pentad's own (`docs/37-newsroom.md`): what an official record says, in plain words, with its sources.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Market news, the mode pill | 33 Agent report |
| Cover | a picture drawn from the article's kind and id. It claims nothing and never looks like a chart | none |
| Kind and time | "Economy · 16 Dec, 07:41", with "Sample data" on sample data | 07 Market news |
| Headline, standfirst | as published | 07 Market news |
| Names | one chip for each name on the list that the notice is about; a tap opens its page (09) | 05 Discover |
| Since revised | under the headline, one line for each figure that its office revised with a later release: what, from, to and the day | none |
| Correction | what was changed in a record beside the article, and when | 64 Buy or sell, the question |
| Text | the paragraphs. A graphic stands after the paragraph it belongs to: one figure with what it is set against, two days side by side, bars, or days ahead | none |
| Sources | each with its name, its link and the time it was read | 73 Sources |
| How it was made | "Written by AI from 2 sources. Checked by code and two AI editors." Then the credit each source asks for | none |
| More from Pentad | up to five other articles | 07 Market news |

## Rules

- Nothing on the screen is worked out by it: every figure in a graphic was put there by code from the article's own facts, and stands as text beside its bar.
- An arrow or a bar is never mint or coral: a rate that rises is neither good nor bad.
- The text is plain text, never markup. A link leads to https only.
- No price and no move of a share or a coin stands here.

## Where it is opened

From Market news, and from another article. At its address at any time.

## States

- **Withdrawn:** a figure it stands on was corrected. The headline and the sources stay; in place of the text stands what was changed and when.
- **Loading:** the blocks above as skeletons.
- **Not there:** "There is no article at this address."
- **Error, offline, signed out:** as on every screen (`design/states.md`).

## Acceptance

- `apps/web/test/article.test.tsx` holds the graphics' text, the revised figure, the correction, the withdrawn article and the links.
- `apps/web/test/new-screens.browser.mjs` opens it at phone size like every later screen.
