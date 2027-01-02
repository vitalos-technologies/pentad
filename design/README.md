# Design

The Owner's mockup is the design (ADR-010), but for the amount of text: the app shows less than the mockup, by the Owner's word (ADR-029). His words: "make as identical as possible", "Do like copy and paste".

## What is here

| Path | What | Made how |
| --- | --- | --- |
| `mockups/NN-name.png` | the Owner's 20 screens, one image each, in walkthrough order | taken from his "Pentad Walkthrough" PDF, unchanged |
| `mockups/measurements/tap-links.json` | the 205 tappable areas in the PDF and where each goes | read from the PDF's link areas |
| `mockups/measurements/text-positions.json` | every line of text the mockup images contain, with its position | read from the images by text recognition (it contains reading errors; use `anchors.json`) |
| `mockups/measurements/anchors.json` | 443 pieces of text with exact wording and their measured centre in the mockup | the positions above, matched to the reference's wording |
| `tokens.json`, `tokens.css` | colours, type, radii and sizes | colours sampled from the images; fonts matched by rendering 20 candidates against the mockup |
| `reference/` | a working HTML and CSS copy of all 20 screens; open `reference/index.html` | written by hand from the mockup, then tuned against `anchors.json` |
| `reference/compare/` | each built screen beside its mockup, as pictures, for looking at on a phone | screenshots of the reference at 390 px, 29 Dec 2026 |
| `screens.meta.json`, `screens/NN-name.md` | one spec per screen: blocks, data, copy, taps, states, acceptance | meta by hand; specs written by `scripts/gen_design_docs.mjs` |
| `navigation.md` | every tap, screen by screen | written by the same script from the tap map |
| `components.md` | the component set and where each is used | by hand, from the reference |
| `states.md` | loading, empty, error and offline wording; live-mode and data-source wording | by hand |
| `brand/` | the mark, redrawn as a vector, and the mark as it appears in the mockup | redrawn by hand |

## How close the reference is

`node scripts/design_check.mjs` (Playwright) measures it: on 29 Dec 2026, all 443 text anchors across the 20 screens
sat within 6 px of their place in the mockup. The same check, pointed at the app in demo mode, is the Phase 6 gate.
Text positions are what is measured; charts, pictures and icon shapes are matched by eye.

## Where the reference differs from the mockup, on purpose

| Difference | Why |
| --- | --- |
| One header height and one bottom bar height | the mockup's two page sizes (845 and 703 px tall) draw the bar 60 to 68 px tall and the header a few px apart; an app has one of each. The reference uses 46 px (header) and 64 px (bar). The app's bar has six places since ADR-039, the mockup's four |
| The letters of the app are lighter | the Owner found the mockup's too heavy (ADR-039). `tokens.json` keeps the mockup's weights; the app's `base.css` draws each with a lighter letter, 600 at most |
| Charts are drawn from seeded sample series | the mockup's lines are pictures; the shapes, colours and weights are what matter |
| Asset logos | NOVA, MERI, ORBT, HELX, KITE, LUMA and VOLT are invented names with invented marks. The reference redraws them; the app shows a coloured circle with the first letter for real names (APP-013) |
| News pictures | cropped from the mockup as sample images. Real pictures come from the news provider with credit |
| Order history: "100 units · Limit", not "Market" | coins are bought with a limit order (ADR-015) |
| The Pentad mark | redrawn as a vector from the mockup image. If the Owner has the original, it replaces `brand/logo.svg` (Q-002) |
| Icons | Lucide icons (ISC licence) where one matches; eighteen drawn for the pack. See `components.md` |

## Where the live app will differ from the mockup, on purpose

| Mockup | Live app | Why |
| --- | --- | --- |
| "5 of 5 researched", "5/5 Assets", "All 5 assets reviewed" | the universe's real counts, for example "150 of 150 researched" | every major name is researched daily (ADR-004) |
| "X posts, bull and bear cases", "62% bullish on X", "X data budget $2/day" | behind the "i" of the title: "reads the news and weighs what speaks for and against"; "62% bullish in the news", "AI budget $6/day" | X is off (ADR-008); copy must match what the code does |
| "Sample data" on every screen | not shown on real data | it labels the fixture only |
| Lines that explain: under each agent, under a finished step, about the limit of an order and others | behind a small "i"; `TAKEN_OUT` in `scripts/design_check.mjs` names each | the Owner: too much text (ADR-029) |
| Invented tickers | real names from the universe | the mockup's names are placeholders |

## Rules for porting to the app

1. Start from `reference/styles.css` and `reference/src/ui.mjs`: each function there is one component (`components.md`).
2. Never write a colour, radius or font size by hand: add a token, or use one.
3. Layout is fixed; data changes values only. If real data cannot fit (a long company name), truncate with an ellipsis
   and keep the row height.
4. Design for 390 px wide. From 360 to 430 px the layout stretches; above 430 px the frame is centred at 430 px.
5. When the mockup and this folder disagree, the mockup wins. Fix the reference in the same change.

## Fonts and licences

Montserrat (headings) and Figtree (everything else), both under the SIL Open Font Licence; files and licences in
`reference/fonts/`. Lucide icons under the ISC licence; licence in `reference/icons/`.
