# 66 Learn

Written by hand: ordered by the Owner on 31 December 2026 ("I want add 'learn' feature", "Add a branding to it"); there is no mockup.

| | |
| --- | --- |
| Mockup | none |
| Code | `apps/web/src/screens/learn.tsx`, `apps/web/src/learn/` |
| Route | `/learn` |
| Bottom bar tab lit | Today |
| Data | none: what is done is kept on the phone |
| Requirements | APP-291, APP-293 |

## Purpose

Short lessons for somebody who never traded, inside the app that they are about. Help says how to use Pentad; Learn says what the thing itself is.

## Its own mark

"Pentad **Learn**", with Learn in lime. Five paths stand for the five blades of Pentad's mark, each in its colour. A blade is faint at first and lights up as its lessons are done.

## Blocks, top to bottom

| Block | Shows and does | Taken from |
| --- | --- | --- |
| Header | back to Menu, the mode pill. The title is there for a screen reader only | 50 Help |
| Mark | the five blades as far as they are lit, "Pentad Learn", one sentence | welcome |
| Next lesson | "Start here", later "Next lesson", in the colour of its path | 01 Today |
| Paths | five that open and close, one at a time, with a bar of four parts; inside their lessons, a tick for what is done | 13 Agents |

## The notice (APP-293)

Now and then the app's own notice, the one that leaves when its line has run out, offers one lesson: the next of a path that was begun, otherwise the first that isn't done. It has
the mark, the lesson's name and "Pentad Learn. About 90 seconds." It waits 4 seconds after a screen is opened, and it counts as left alone once it has shown. Opening any lesson, or finishing one,
starts the count again. A notice about a passkey always comes first.

## Rules

- No lesson gives advice, names a real company or says what a price will do. The banned words hold here too.
- Nothing leaves the phone, and nothing is counted about who learns what.
