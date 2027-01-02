# ADR-039: News in the bottom bar, and lighter letters

Status: accepted, 1 Jan 2027, by the Owner: "Add new to the bottom nav" (read as "news") and "I feel the font weight is too much". It changes nothing about what
Pentad may trade, spend or decide.

**Context.** Market news was two taps away, in the menu. The mockup's headings and figures are drawn in the two heaviest letters of Montserrat and Figtree.

**Decision.** This goes before ADR-010 for the bar, for the top of Market news and for the weight of the letters and the shade of the two bars, and for nothing else.

1. **The bar has six places:** Today, Portfolio, Proposals, News, Scorecard, Agents (five since ADR-030: Portfolio is a tab on Today). News has the menu's own icon and opens Market news. Its row in the menu stays.
   It stands fourth, so that every tap area of the walkthrough still holds the place it led to.
   Its place is lit on Market news and on Calendar, which goes back to Market news.
2. **Market news is a tab screen** like the others: the menu button, the wordmark, the mode and the bell, and no way back to Today. The top of a tab is taller than
   a back link, so what stands below it is 10 to 14 px lower than in the mockup.
3. **Every letter is drawn one step lighter, and none is heavier than 600.** The styles keep the mockup's weights, and `base.css` alone says which letter stands for
   which: Montserrat 700 and 800 are drawn with 600; Figtree 700 and 800 with 600, 600 with 500, 500 with 400. So a screen that is built from the mockup later is
   as light as the rest without a word in its own styles. Sizes, places and colours stay.
4. **Both bars have a shade of their own** (the Owner, 1 Jan 2027, in the evening: "Make top nav bar to a different shade, maybe darker or lighter", then "make the
   bottom bar the same shade too"): `bar-bg`,
   lighter than the page, on every screen, and the phone's own bar above it has the same. Darker was tried: the page is so near to black that it hardly shows.

**How it is held.** `make design-check` measures the six labels on each of the 20 screens, and each text of Market news at its new height (`BAR`, `SHIFTED`). A test
holds that the app has no letter above 600 and that no style names a font file of its own. Contrast is measured as before, on `bar-bg` too, and the browser tests hold that the
bar at the top differs from the page and equals the strip above it and the bar at the bottom.

**Consequences.** From 320 px on each place is at least 44 px wide. Below that six places share the width, with smaller labels (10.5 px below 360 px, so that six stand in one line with the text alone at up to 130%): at 180 px, a small phone with
everything twice as large, a place is 24 to 37 px wide. Three font files fewer are loaded: four in place of seven.
