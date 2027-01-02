# 46 Display and privacy

Written by hand: this screen has no mockup (ADR-026). It uses the settings card and the switch of Agents.

| | |
| --- | --- |
| Route | `/preferences` |
| Bottom bar tab lit | Today |
| Opened from | the menu |
| Data | none: it asks for nothing, and what is chosen here goes nowhere |
| Requirements | APP-246 |

## Purpose

What this device remembers for the eye alone.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Line | "Kept on this device"; its "i" says that another device has its own, what a sign-out forgets, and that larger text is the phone's own setting, up to 200% |
| Hide amounts | each choice is its name and its switch, and what it does stands behind its "i" (ADR-029). The same choice as the eye on Today (`pentad:hide-amounts`, the only one that outlives a sign-out, APP-245). Percentages, market prices and what an order costs always show |
| Larger rows | rows of lists get 68 px and those of menus and settings 54 px (`pentad:larger-rows`, forgotten at a sign-out). Room and not text, so nothing is cut that was whole |
| Less motion | nothing slides or turns: the menu, the welcome, notices, Learn's cards and signs, and the opening picture once the app is there. A sign that something loads grows fainter and back instead (`pentad:less-motion`, forgotten at a sign-out). The phone's own setting for less motion does the same |
| Home screen | installed or not; if not, a link row to Help's article on installing |

## States

- **Loading, error, signed out:** none. It is there without a connection too.
- A device that refuses storage has the choice until the app is closed.
