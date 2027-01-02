# Components

The component set, taken from the mockup. Each row names the function in `design/reference/src/ui.mjs` (or the markup
in `screens.mjs`) and the CSS class in `design/reference/styles.css` that the app's React component is ported from.
Sizes are px at a 390 px frame. Colours are token names from `design/tokens.json`.

## Shell

| Component | Reference | Look | Used on |
| --- | --- | --- | --- |
| Frame | `.frame`, `.content` | background `bg`; 14 px side padding | all |
| Tab header | `hdrTab()` `.hdr.tab` | menu button 44 px with a 24 px icon (ADR-025), lime mark 30 px, wordmark Figtree 800 27 px, Paper mode pill, bell 24 px with a 9 px lime dot while something is unread; 47 px tall with 5 px clear below it. On `bar-bg`, lighter than the page, as is the phone's own bar above it (ADR-039). It stays at the top while the rest scrolls, and so does the back header, with a line under it once something is behind it (APP-022). `.safe` stands under it on the main screens: 36 px at least, `surface-2`, 13.5 px semibold in coral or amber, a chevron at its right (APP-262). Below 360 px the mark goes and the word stays | 01, 13, 15, 20 |
| Menu drawer | app only: `.drawer` | from the left over the screen, 320 px or the width less 44 px, `bg` with a 1 px `border`; search field, groups under 13 px `text-2` headings, rows 44 px with a 22 px icon; "Sign out" last, under a line and 18 px lower (APP-023) | 01, 13, 15, 20 |
| Back header | `hdrBack()` `.hdr.sub` | chevron and parent name Figtree 700 15.5 px, Paper mode pill right; 41 px tall with 5 px clear below it | all others |
| Paper mode pill | `paperPill()` `.paper` | 29 px tall, full radius, `pill-paper-bg` with `pill-paper-border`, lime 8 px dot | header |
| Title | `title()` `.title` | Montserrat 800; 31 px on back screens (35 px `.big`, 27 px `.compact`), 27 px on tab screens with a sub-line; "Sample data" right, 13 px `text-2` | all |
| Section heading | `h2()` `.h2row` | Montserrat 700 21 px, optional right slot, optional "i" or time beside it | most |
| Short line with an "i" | `Short`, `More` in `components/short.tsx` | one line, 13.5 px `text-2`, an info mark of 17 px; its words open under the line (ADR-029) | most; not in the mockup |
| Bottom bar | `nav()` `.nav` | 64 px tall, `bar-bg` as the bar at the top (ADR-039), 1 px `nav-border` top; six items, icon 26 px over label 12 px (10.5 px below 360 px); active `lime-text` weight 700 | all |

## Cards and rows

| Component | Reference | Look | Used on |
| --- | --- | --- | --- |
| Card | `.card` | `surface`, 1 px `border`, radius 16; `.wide` runs 8 px wider each side | all |
| Call-to-action card | `.card.cta` | `surface-2`; tile left, title Montserrat 700 17 px, sub 13.5 px `text-2`, lime arrow button right | 01, 05, 08, 09, 14 |
| Icon tile | `tile()` `.tile` | 44 px, radius 10; olive (`tile-olive`, lime icon), green, purple, red | cards, notifications |
| Arrow button | `arrowBtn()` `.arrow-btn` | 30 px lime circle, dark arrow | cta cards |
| Link row | `linkRow()` `.linkrow` | card with icon or tile, Montserrat 700 15.5 px label, optional right text, chevron | 03, 06, 07, 12, 18, 19 |
| List row | `.row` | 55.6 px tall, 1 px `divider` between rows; logo, ticker 16 px 700, sub 13 px `text-2`, numbers right | 01, 03, 05, 06, 19 |
| Asset logo | `logo()` `.logo` | coloured circle 30 to 40 px with a letter or glyph | rows, cards |
| Signals | `sig()` `.sigs` | `F+ S= T-` in 13.5 px `text-2`, true minus sign | 01 |
| Key-value table | `kv()` `.kv` | rows 28 px, label `text-2` 14 px, value 15 px 700; a figure in it stays on one line | 04, 10, 13, 17 |
| Checks list | `checks()` `.checks` | rows 31 px; mint tick circle or coral cross circle, label, value right (`coral` when failed) | 15, 16 |
| Timeline | `.timeline` | icon column joined by a thin line; title Montserrat 700, note, time right | 14, 18 |
| Stats | `.stats3`, `.stats4` | big figure Figtree 800 over a 13 px label; cells split by `divider` | 14, 20 |

### Rows by day (APP-253)

Every screen that is a list of rows by day is made of these, in `apps/web/src/components/day-list.tsx`; none builds its own.

| Part | What it does |
| --- | --- |
| `DayList` | a card for each day with its rows, "Show older" for the next page, the line for an empty list. Rows that came while somebody reads further down wait behind "This has changed." with "Load it" |
| `ListRow` | a logo or tile of 33 px, one line of text, a line under it (`inLine` keeps each dot, "UK" and number of fills with what it belongs to), a figure at the right, an arrow if it leads to one of the app's screens |
| `ListSearch` | the search field, by name: what is typed finds names on the phone, up to six to pick from, and only the picked ticker goes to the Worker, which searches all pages. Emptying the field shows everything again |
| `Chips` | the filter, 34 px, from `parts.tsx` |

How to use them:

1. The answer is `{ mode, sample, as_of, items, next }`. Each item has an `id` and an `at`, newest first; `next` is the cursor of the next page, or null.
2. The filter and the search go into `Screen`'s `chooses`. They then stand in every state, and another choice begins with the loading blocks, never with the rows of the choice before.
3. Keep both with `useKept`, and put them into the address that `Screen` reads and into `older`. The search is a ticker there, never typed words: nothing the Owner types goes into an address.
4. Give `DayList` a `key` of filter and search: another choice is another list.
5. A row on an older page is not read again until the list begins anew. Where a row has a state that can still change, such as an order's, the screen it opens says how it stands now.
6. Look at it with amounts longer than the sample's, a loss among them, at every width from 180 to 390 px: a short sample hides what breaks.
7. Count its words (ADR-029): names, figures, states and buttons stay, what explains goes behind an "i" (`Short`, `More`). Then write its limit into `MOST` in `apps/web/test/words.test.tsx`.
8. Add the screen to `LATER` in `apps/web/test/screens.ts` with its answers: it then passes what every screen has to, in the unit tests, in the browser and in the pictures.

### A later screen in the app (ADR-026)

Four files have a comment with each number, or for the styles with each menu group. Put your lines under yours and leave the comments where
they are: git then joins several screens without a conflict.

| File | What goes there |
| --- | --- |
| `apps/web/src/routes.ts` | its id, name and address, the name and address as in `docs/10-product-spec.md` |
| `apps/web/src/screens.tsx` | how its file is loaded |
| `apps/web/test/screens.ts` | its answer and its own states (`LATER`); constants above it under its group, named after the screen; types as `of.Allocation`, not in the import list |
| `apps/web/src/styles/index.css` | its styles, if it needs any, under its group |

A screen of what only this phone keeps, or of fixed words, asks the Worker nothing: it is made with `OwnScreen` in place of `Screen`, and has `api: null`
in `LATER`, with `kept` for what the phone has stored when it is opened. It has no loading, error or signed-out state, and works offline.

What a screen says in its own states stands in its page, `design/screens/NN-name.md`, and not in `design/states.md`.

The menu needs nothing: all later screens have their place and their words there (`components/places.tsx`) and show once they are in the app.
The Menu screen has them below its drawn rows.

## Controls

| Component | Reference | Look | Used on |
| --- | --- | --- | --- |
| Primary button | `.btn.primary` | lime, dark text, Montserrat 700 15.5 px, 42 to 44 px tall, radius 10 | 04, 06, 10, 11, 15, 17 |
| Outline button | `.btn.outline` | 1 px `text-3` border | 04, 15, 16 |
| Danger button | `.btn.danger` | 1.5 px coral border, coral text and icon; always confirms | 13, 18 |
| Mini button | `.mini-btn` | lime pill 24 px with arrow | 12 |
| Call pill | `callPill()` `.call` | 24 px tall, radius 6, 13.5 px 700; Buy `mint`, Hold `pill-hold`, Sell and Blocked `coral`, Queued `amber` | many |
| Kind tag | `.kind` | outline tag: AI in `purple`, Code in `text-2` | 13 |
| Chips | `chips()` `.chip` | 32 px pills; active is lime with dark text | 05, 07, 08, 12, 19 |
| Two-way switch | `.seg2` | two halves, active lime (rounded inside on Price alert, flat on Agents) | 11, 13 |
| Three-way switch | `.seg3` | three cells, active lime | 20 |
| Range tabs | `.ranges` | 13 px 700 labels; active is a lime pill (square corners on the chart card) | 04, 10 |
| Toggle | `toggle()` `.toggle` | 38 by 21 px, mint when on | 11, 13 |
| Search field | `.field` | 44 px, radius 14, search icon, placeholder 15.5 px `text-2`, filter icon | 05, 19 |
| Stepper | `.target` | minus and plus circles around a 40 px figure | 11 |
| Badge | `.badge` | lime pill with a dark count | 02 |

## Charts (`design/reference/src/charts.mjs`)

| Chart | Function | Look |
| --- | --- | --- |
| Area | `area()` | 2.2 px line in `lime`, fill fading to nothing, dashed grey comparison line, ring on the last point |
| Sparkline | `spark()` | 2 px line, `mint` up or `coral` down |
| Donut | `donut()` | 34 px ring, 2 px gaps, count and label in the hole |
| Candles | `candles()` | `mint` and `coral` candles, `purple` average with a value tag, dashed `mint` last-price line with a tag, volume bars |
| Alert chart | `alertChart()` | `mint` area with a dashed `amber` target line and a bell |
| Bars | `.bar`, `.limitbar`, `.progress`, `.segs` | 6 px tracks; mint fill; coral for the part over a limit |

## Icons

Lucide (ISC), 24 px grid, 2 px stroke, in the current text colour: bell, eye, arrows, chevrons, compass, star, calendar,
clock, shield-check, shield-x, lock, check, circle-check, circle-x, file-text, search, bookmark, grip-vertical, info, zap, server, globe, circle-minus, circle-plus, octagon, smartphone, download, copy,
maximize, pencil, chart-candlestick, chart-no-axes-column, trending-up, square-check, settings-2 (turned over: the mockup has its
top knob on the right).

Drawn for the pack because nothing matched the mockup: `logo` (the mark), `home` and `agents` (bottom bar), `chat`
(Sentiment), `wallet`, `newspaper`, `calendar-days`, `server`, `chart-candlestick`,
`arrow-left-right`, `arrow-up-down`, `briefcase` (the manager) and `briefcase-business` (Manager view), `alpaca`, and the sample marks `nova`, `kite`, `planet`, `dna`.

Agent colours, the same everywhere: Fundamentals `purple`, Sentiment `cyan`, Technicals `amber`, Portfolio manager
`lime`, Risk gate `mint`.

## Accessibility notes for the port

- Lime on the dark background and dark text on lime both pass AA; `text-2` on `surface` passes AA for 13 px and up.
- Every icon-only control needs a label (the reference has `aria-label` on the header links; add the rest).
- Call pills carry their word, signals carry their sign, grades carry Right or Wrong: colour is never alone (APP-009).
- Tap targets under 44 px in the mockup (bookmarks, bells in rows, the range tabs) get an invisible 44 px hit area.
- One rule in `apps/web/src/styles/base.css` gives every link and button at least 44 by 44 px around its middle, unseen. Rows
  that are drawn lower than that and touch each other share the space between them, as the mockup's heights win.
