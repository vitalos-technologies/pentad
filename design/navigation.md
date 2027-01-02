# Navigation: every tap in the Owner's walkthrough

Written by `scripts/gen_design_docs.mjs` from the link areas in the mockup PDF (`design/mockups/measurements/tap-links.json`,
205 areas). Each row is one tappable area: where it is, the words inside it, and where it goes. The app must
honour every row (gate: Phase 6, "every tap in the navigation map works"). A tap target named by position has no text
inside it in the mockup (a chart, an icon).

## Rules that hold on every screen

- The menu button opens the menu over the screen: a list of what is on Menu, with a search. The Pentad wordmark opens Today, and on Today
  goes to its top. Both are the Owner's decision after the walkthrough (ADR-025), where the wordmark opened Menu.
- On other screens the back link returns to the parent named beside it. When the screen was
  opened from there, that is one step back; otherwise the parent takes the screen's place. So the phone's own back never leads
  into a screen that was just left. The full-screen chart is a step of its own: the phone's back closes it.
- The Paper mode pill opens Agents. The bell opens Notifications.
- The bottom bar opens Today, Proposals, News, Scorecard and Agents. News is the Owner's decision after the
  walkthrough (ADR-039): it has the header of a tab, where the walkthrough had a back link to Today. Portfolio is a tab on Today (ADR-030).
- "Price alerts" on Menu opens the list of all alerts (APP-241). The walkthrough had the form of its example name there.
- "Manager view" on Position opens the agents' report on that name (APP-105). The walkthrough had the whole run there.

## 01 Today (`/`)

| Tap | Goes to |
| --- | --- |
| Header: menu button | the menu over the screen |
| Header: Pentad wordmark | 01 Today |
| Header: Paper mode pill | 13 Agents |
| Header: bell | 12 Notifications |
| "Portfolio value / Sample data / $102,420" | 03 Portfolio |
| area at 5, 166 (380 x 102) | 20 Scorecard |
| "5 of 5 researched / Today, 21:42" | 14 Daily run |
| "1 proposal to review / Buy NOVA · 4% of portfolio" | 15 Proposals |
| "Watchlist" | 06 Watchlist |
| "$412.60 / NOVA / Novaline Systems" | 09 Asset detail |
| "MERI / $196.02 / Hold" | 04 Position |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 02 Menu (`/menu`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 01 Today |
| Header: Paper mode pill | 13 Agents |
| "Paper portfolio / $102,420.00" | 03 Portfolio |
| "Discover" | 05 Discover |
| "Watchlist" | 06 Watchlist |
| "Market news" | 07 Market news |
| "Calendar" | 08 Calendar |
| "Notifications" | 12 Notifications |
| "Price alerts" | 41 Alert centre |
| "Order history" | 19 Order history |
| "Daily run / Complete" | 14 Daily run |
| "Risk controls / Live locked" | 13 Agents |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 03 Portfolio (`/portfolio`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 01 Today |
| Header: Paper mode pill | 13 Agents |
| "MERI" | 04 Position |
| "$7,840.80 / Meridian Cloud / +5.96%" | 04 Position |
| "Order history" | 19 Order history |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 04 Position (`/portfolio/:symbol`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 03 Portfolio |
| Header: Paper mode pill | 13 Agents |
| "Manager view / Hold while earnings remain on track." | 33 Agent report |
| area at 197, 577 (188 x 51) | 19 Order history |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 05 Discover (`/discover`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 01 Today |
| Header: Paper mode pill | 13 Agents |
| area at 323, 108 (59 x 56) | 06 Watchlist |
| "NOVA / $412.60 / Novaline Systems" | 09 Asset detail |
| "Research watchlist / 5 of 5 slots in use" | 06 Watchlist |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 06 Watchlist (`/watchlist`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 01 Today |
| Header: Paper mode pill | 13 Agents |
| "NOVA / Novaline Systems" | 09 Asset detail |
| area at 284, 220 (98 x 238) | 05 Discover |
| "MERI / Meridian Cloud" | 04 Position |
| "Discover assets" | 05 Discover |
| area at 9, 574 (373 x 53) | 01 Today |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 07 Market news (`/news`)

| Tap | Goes to |
| --- | --- |
| Header: menu button | the menu over the screen |
| Header: Pentad wordmark | 01 Today |
| Header: Paper mode pill | 13 Agents |
| "Novaline raises guidance / as revenue climbs 31%" | 09 Asset detail |
| "Used by Fundamentals" | 14 Daily run |
| "Meridian adds two cloud regions" | 04 Position |
| area at 11, 578 (368 x 55) | 08 Calendar |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 08 Calendar (`/calendar`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 07 Market news |
| Header: Paper mode pill | 13 Agents |
| "21:15 / Q4 earnings / Wednesday, 13 Jan" | 04 Position |
| "21:30 / Novaline Systems / Investor call" | 09 Asset detail |
| "1 reminder set" | 12 Notifications |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 09 Asset detail (`/asset/:symbol`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 01 Today |
| Header: Paper mode pill | 06 Watchlist |
| "200-day average" | 10 Advanced chart |
| "Fundamentals / Positive · 7/10" | 07 Market news |
| "Technicals / Pass" | 10 Advanced chart |
| "Buy NOVA · 4% of portfolio / Review paper proposal" | 15 Proposals |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 10 Advanced chart (`/asset/:symbol/chart`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 09 Asset detail |
| Header: Paper mode pill | 13 Agents |
| area at 306, 67 (42 x 53) | 11 Price alert |
| "Novaline Systems" | 09 Asset detail |
| area at 6, 580 (381 x 57) | 11 Price alert |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 11 Price alert (`/asset/:symbol/alert`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 09 Asset detail |
| Header: Paper mode pill | 13 Agents |
| area at 10, 299 (371 x 94) | 10 Advanced chart |
| area at 8, 578 (374 x 57) | 12 Notifications |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 12 Notifications (`/notifications`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 01 Today |
| Header: Paper mode pill | 13 Agents |
| "Proposal ready / 21:42 / Buy NOVA · 4% of portfolio" | 15 Proposals |
| "Research complete / All 5 assets reviewed" | 14 Daily run |
| "NOVA crossed $410 / 19:16 / Price alert triggered" | 09 Asset detail |
| "KITE order filled / 23 Dec / 100 shares sold at $25.10" | 19 Order history |
| "ORBT proposal blocked / 21 Dec / Position limit exceeded" | 16 Risk review |
| "Alert settings" | 13 Agents |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 13 Agents (`/agents`)

| Tap | Goes to |
| --- | --- |
| Header: menu button | the menu over the screen |
| Header: Pentad wordmark | 01 Today |
| Header: bell | 12 Notifications |
| "Daily at 21:15 UK · After US close / Sample data" | 14 Daily run |
| "Fundamentals / Earnings, analyst changes and news" | 07 Market news |
| "Sentiment / X posts, bull and bear cases" | 14 Daily run |
| "Technicals / Price vs rising 200-day average" | 10 Advanced chart |
| "Portfolio manager / Buy, hold or sell with position size" | 15 Proposals |
| "Risk gate / Caps, stops and kill switch" | 16 Risk review |
| "Alpaca / Connected / US stocks & crypto" | 03 Portfolio |
| "Proposal alerts" | 12 Notifications |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |

## 14 Daily run (`/runs/latest`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 13 Agents |
| Header: Paper mode pill | 13 Agents |
| "Fundamentals / Earnings and news reviewed" | 07 Market news |
| "Technicals / 21:30 / Price trends checked" | 10 Advanced chart |
| "Portfolio manager / 21:39 / Selected NOVA for review" | 15 Proposals |
| "Risk gate / 21:42 / All five checks passed" | 13 Agents |
| "Buy NOVA / 4% of portfolio · Awaiting approval" | 15 Proposals |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 15 Proposals (`/proposals`)

| Tap | Goes to |
| --- | --- |
| Header: menu button | the menu over the screen |
| Header: Pentad wordmark | 01 Today |
| Header: Paper mode pill | 13 Agents |
| Header: bell | 12 Notifications |
| "Buy NOVA / Novaline Systems" | 09 Asset detail |
| "Revenue up 31%, guidance raised" | 07 Market news |
| "12% above a rising 200-day average" | 10 Advanced chart |
| "Risk checks / 5 of 5 passed / Position limit" | 13 Agents |
| area at 9, 682 (259 x 55) | 17 Review order |
| "Skip" | 01 Today |
| Bottom bar: Today | 01 Today |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 16 Risk review (`/proposals/:id/risk`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 15 Proposals |
| Header: Paper mode pill | 13 Agents |
| "Risk checks / 4 of 5 passed / Failed" | 13 Agents |
| "View risk limits" | 13 Agents |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 17 Review order (`/proposals/:id/review`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 15 Proposals |
| Header: Paper mode pill | 13 Agents |
| "Buy NOVA / Market closed / Novaline Systems" | 09 Asset detail |
| "5 of 5 risk checks passed" | 13 Agents |
| area at 8, 535 (374 x 56) | 18 Order status |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 18 Order status (`/orders/:id`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 15 Proposals |
| Header: Paper mode pill | 13 Agents |
| "Buy NOVA / Limit order · Alpaca paper" | 09 Asset detail |
| "Risk checks passed / 21:42" | 13 Agents |
| "Order history" | 19 Order history |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 19 Order history (`/orders`)

| Tap | Goes to |
| --- | --- |
| Header: back link | 03 Portfolio |
| Header: Paper mode pill | 13 Agents |
| area at 97, 132 (95 x 44) | 18 Order status |
| "28 Dec / Buy NOVA / $4,096.53" | 18 Order status |
| "40 shares · Limit / Buy ORBT / $5,400.00" | 04 Position |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Scorecard | 20 Scorecard |
| Bottom bar: Agents | 13 Agents |

## 20 Scorecard (`/scorecard`)

| Tap | Goes to |
| --- | --- |
| Header: menu button | the menu over the screen |
| Header: Pentad wordmark | 01 Today |
| Header: Paper mode pill | 13 Agents |
| Header: bell | 12 Notifications |
| "Pentad +2.42% / Buy & hold +1.10%" | 03 Portfolio |
| "Check accuracy / Fundamentals" | 14 Daily run |
| "Open" | 15 Proposals |
| area at 7, 656 (378 x 36) | 19 Order history |
| Bottom bar: Today | 01 Today |
| Bottom bar: Proposals | 15 Proposals |
| Bottom bar: Agents | 13 Agents |
