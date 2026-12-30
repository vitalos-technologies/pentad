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
| Line | the choices stay on this device |
| Hide amounts | the same choice as the eye on Today (`pentad:hide-amounts`, the only one that outlives a sign-out, APP-245). Percentages, market prices and what an order costs always show |
| Larger rows | rows of lists get 68 px and those of menus and settings 54 px (`pentad:larger-rows`). Room and not text, so nothing is cut that was whole |
| Less motion | the menu opens at once and does not slide in (`pentad:less-motion`). It is the one thing that moves, and the phone's own setting for less motion stops it too |
| Line | larger text is the phone's own setting, up to 200% |
| Home screen | installed or not, and how to install |
| Help and glossary | link row |

## States

- **Loading, error, signed out:** none. It is there without a connection too.
- A device that refuses storage has the choice until the app is closed.
