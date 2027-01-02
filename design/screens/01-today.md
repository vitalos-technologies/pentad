# 01 Today

Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.

| | |
| --- | --- |
| Mockup (source of truth) | `design/mockups/01-today.png` (390 x 845 px) |
| Working copy | `design/reference/screens/01-today.html` |
| Route | `/` |
| Bottom bar tab lit | Today |
| Data | `GET /api/today` |
| Requirements | APP-101, APP-102, APP-263 |

## Purpose

The one-glance answer: what the portfolio is worth, how it compares with doing nothing, what the last run found, and whether anything needs the Owner.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Header | menu button (opens the menu over the screen), wordmark (goes to the top), Paper mode pill (opens Agents), bell with unread state (opens Notifications) |
| Portfolio value | `portfolio.value` in whole dollars; the eye toggles hiding amounts on this device; tapping the block opens Portfolio |
| Last day | `portfolio.last_day`: the change in dollars and per cent, "since" the last close or "on" the day that is over (APP-263); not in the mockup, and absent before the first close |
| Return legend | `since_start_pct` in lime with a solid line; `benchmark_pct` with a dashed line, labelled Buy & hold |
| Equity chart | Pentad's daily closing value as a lime area; the benchmark as a dashed grey line; a ring marks the latest point; tap opens Scorecard |
| Run row | `run.researched.done` of `run.researched.total` researched, and when the run finished; a mint tick when complete, amber when degraded, coral when failed; tap opens Daily run |
| Proposal card | shown only when proposals wait: the count and the first proposal's summary; tap opens Proposals |
| Lists | Watchlist, All stocks, Portfolio, one at a time (ADR-030); which one is open is kept while Today is left and come back to. All stocks reads `GET /api/discover`, Portfolio `GET /api/portfolio`, each when it is opened |
| Watchlist | the watchlist in the Owner's order, its first five at the top: logo, ticker, name, how far the price has moved (ADR-034; the mockup's three signs stand on the name's own page), last price, the manager's call; at its foot a row that opens Discover to add more |

## Copy, word for word (sample data from the mockup)

The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.

In reading order. Fixed wording must match exactly; figures, names and dates are sample data from
`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.

- Pentad
- Paper mode
- Portfolio value
- Sample data
- $102,420
- +2.42% since start
- Buy & hold +1.10%
- 5 of 5 researched
- Today, 21:42
- 1 proposal to review
- Buy NOVA · 4% of portfolio
- Watchlist
- NOVA
- Novaline Systems
- F+
- S+
- T+
- $412.60
- +1.8%
- Buy
- MERI
- Meridian Cloud
- T=
- $196.02
- +0.9%
- Hold
- ORBT
- Orbit · Crypto
- S=
- $57.30
- +0.4%
- HELX
- Helix Biologics
- F=
- S−
- $88.14
- −0.6%
- KITE
- Kite Energy
- F−
- T−
- $23.75
- −2.9%
- Sell

## Taps in the mockup

| Tap | Goes to |
| --- | --- |
| "Portfolio value / Sample data / $102,420" | 03 Portfolio |
| area at 5, 166 (380 x 102) | 20 Scorecard |
| "5 of 5 researched / Today, 21:42" | 14 Daily run |
| "1 proposal to review / Buy NOVA · 4% of portfolio" | 15 Proposals |
| "Watchlist" | 06 Watchlist |
| "$412.60 / NOVA / Novaline Systems" | 09 Asset detail |
| "MERI / $196.02 / Hold" | 04 Position |

## States

- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.
- **Empty:** No run yet: "The first run is tonight at 21:15 UK." Nothing on the watchlist: "Nothing on your watchlist yet."
- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.
- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.

## With real data

With the full universe the run row reads, for example, "150 of 150 researched". Names open Position when held, Asset detail when not.

## Acceptance

- In demo mode, `node scripts/design_check.mjs 01` puts the text within 6 px of the mockup (33 anchors).
- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).
- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.
