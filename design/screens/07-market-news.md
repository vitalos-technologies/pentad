# 07 Market news

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/07-market-news.png` (390 x 703 px) |
| Working copy | `design/reference/screens/07-market-news.html` |
| Route | `/news` |
| Bottom bar tab lit | News |
| Data | `GET /api/news` |
| Requirements | APP-108, APP-305, APP-313, APP-309, INT-084, INT-085, INT-086 |

## Purpose

A news page laid out by subject (ADR-040): the stories about your stocks first, then markets, the economy, companies, technology and crypto, from the top outlets and about the names Pentad follows.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Sections | one row that scrolls to the side and stays under the bar while the page scrolls (APP-313): All, Your stocks, Pentad when it has published an article, Official when offices published something, then Markets, Economy, Companies, Technology and Crypto, each when there is something in it, and Saved. All is the edition; every other one is a list, and Your stocks goes stock by stock. An outlet's list has its name here while it is open |
| Note | only when something is not of just now: a source that didn't answer the last time, or while the evening run comes first. A source that sent nothing is simply not there |
| Feature story | the weightiest story of the last twelve hours: picture or drawn cover, ticker or outlet, kind, age, headline, a bookmark where it can be saved; "Used by Fundamentals" appears when a fact sheet cited it and opens that verdict. Without one the next part opens the page |
| Your stocks | first when there is any: one story for each stock that is held, on the watchlist or has a proposal that waits, five at most: ticker in its colour with its move of today, age, headline, picture or the stock's mark; "View all" |
| Pentad's reading | one quiet line under a story about one stock, once for each stock: the engine's stored reading of the stock and its age, to its page in Intelligence. Nothing when there is none of the last three days |
| From Pentad | only when Pentad has published an article (`docs/37-newsroom.md`): the three newest, each with its drawn cover, its kind and time, and its headline; a tap opens the article (77), "View all" the section with up to 30. A withdrawn one is never there, and an article is never the feature story |
| Official news | below the subjects: what official bodies published in the last seven days, up to four, the weightiest of the newest day (ADR-045): time or day, the office's own title or our code's line from its figures, the stocks it names, the office. A tap opens the office's page. A record that has an article of Pentad's own is left to it here. "View all" has up to 100, the newest first, and says how many other notices there were. Where a title may point at a person, a line of our code's stands in its place: the office, and the stock the notice names, with the way to it; for all the others of an office and a day one line with how many, in the section alone. What an office asks to stand beside its records stands at the foot |
| Markets, Economy, Companies, Technology, Crypto | each when there is something in it: one story with a larger cover, up to three more with who tells it, how many others tell the same and its age; no stock twice and at most two of one outlet while there are others; "View all" with how many there are |
| By outlet | the outlets that have something, two beside each other: initials, name and number of stories, to the outlet's whole list, where also stands what is about none of the five subjects |
| Market calendar | link row to Calendar |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Today
- Paper mode
- Market news
- Sample data
- Watchlist
- Markets
- Saved
- NOVA
- · Company update · 2h
- Novaline raises guidance as revenue climbs 31%
- Used by Fundamentals
- Latest
- MERI
- · 3h
- Meridian adds two cloud regions
- HELX
- · 5h
- Helix sets a date for trial results
- KITE
- · 7h
- Oil prices weigh on energy stocks
- Market calendar

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Novaline raises guidance / as revenue climbs 31%" | 09 Asset detail |
| "Used by Fundamentals" | 14 Daily run |
| "Meridian adds two cloud regions" | 04 Position |
| area at 11, 578 (368 x 55) | 08 Calendar |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** "No news in the last three days."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

Kinds: Company update, Earnings, Analyst, Filing (SEC), Economy, an outlet's story, and Pentad's own articles, which stand by themselves and open in the app; while the newsroom is off nothing on the page speaks of them. An office's record is a title and a link, never a story: nobody chose it, no AI read it, and it has no bookmark. Sources are credited on each item. Only a headline and a link are shown (CMP-005). Every headline opens where it was published, in a new tab. An outlet's story has its initials on a colour in place of a picture, never its logo, and no bookmark, because nothing of it is stored (CMP-015). A move is shown only when it is today's, from a stored close or a price that another screen asked for; no price is asked for here. The sample shows invented outlets; on real data the eight the Owner said yes to (ADR-040). One that gave nothing isn't there, and Sources (73) says so.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 07` puts the text within 6 px of the mockup (12 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
