# 47 System health

Written by hand: this screen has no mockup (ADR-026). It uses the card, rows and headings of the 20.

| | |
| --- | --- |
| Route | `/system` |
| Bottom bar tab lit | Agents |
| Opened from | the menu drawer, group "More", and the end of Menu |
| Data | `GET /api/system` |
| Requirements | APP-247 |

## Purpose

Whether each part of Pentad works, and when it last did.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Heading | "Each part by itself", and when this was looked at |
| Prices | the evening's own look whether each name's price of the day is stored; opens Daily run |
| Research | how the evening's research ended; opens Daily run |
| Broker | how Alpaca's account answers now, and whether orders are being watched; opens Agents |
| Match with Alpaca | the last comparison that was finished and found no difference; opens Agents |
| Notifications | whether a phone gets them, and when one last did; opens Notifications |
| Line | what "Working" means, and what it does not |

## What the states say

| Word | When | Colour |
| --- | --- | --- |
| Working | the last try went well | mint |
| Not working | the last try did not, or a safety notice has reached no phone | coral |
| Overdue | the last good one is older than it should be: an evening's step after 26 hours, a comparison or a watch over the orders ten minutes after it was due | amber |
| Not known | it could not be read, a comparison was not finished or has found a difference only once, or a phone has not been sent anything yet | amber |
| Not in use | nothing is there yet to look at, and the row says why | grey |

What is not known is never shown as well. No reason, address or name of a key stands here: Daily run, Agents and Notifications have the words.

## States

- **Loading, error, offline:** as on every screen (`design/states.md`).
- **Empty:** before live data has begun, each row says "Not in use" and why.
