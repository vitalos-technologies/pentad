# Alerts and notifications

What reaches the Owner's phone and when. Two rules from the mockup: a price alert "only sends a notification. It won't
place an order", and approving a trade is always a deliberate tap inside the app.

## 1. Kinds

| Kind | Category | Title, body (mockup wording) | Opens |
| --- | --- | --- | --- |
| Proposal ready | Trades | "Proposal ready", "Buy NOVA · 4% of portfolio" | Proposals |
| Proposal ending | Trades | "Proposal ends at 21:15 UK", "Buy NOVA"; "2 proposals end at 21:15 UK", "Buy NOVA, Sell KITE". Once an evening, two hours before, for all that still wait | Proposals |
| Proposal blocked | Trades | "ORBT proposal blocked", "Position limit exceeded" | Risk review |
| Order filled | Trades | "KITE order filled", "100 shares sold at $25.10"; "NOVA order partly filled", "4 of 9.895 shares bought at $413.00. Pentad cancelled the rest, so that the stop-loss can be placed." | Order status |
| Stop-loss sold | Trades | "NOVA stop-loss sold", "9.895 shares sold at $379.00"; "NOVA stop-loss sold a part", "4 of 9.895 shares sold at $379.00. The rest was not filled." Sent even when "Proposal alerts" is off, once | Order status |
| Order ended | Trades | "NOVA order not filled", "The limit was not reached" | Order status |
| Research complete | Research | "Research complete", "All 150 assets reviewed" | Daily run |
| Run problem | Research | "Daily run incomplete" and what was missing, or "Daily run finished", "148 of 150 assets reviewed"; a day without a run too | Daily run |
| Goes without | Research | "What the daily run goes without", "The broker is not connected."; later "The daily run is whole again". Told when a lasting cause appears, changes or goes, and not every evening | Daily run |
| Weekly report | Research | "The weekly report is written", "The week to 15 January. The Scorecard has the newest figures." In the app only, once a week while the trial runs | Scorecard |
| Name ended | Research | "NOVA is called NVLA now" or "NOVA was taken over", "Pentad has no price for it any more. A new list of names, built on Agents, puts another in its place." | Agents |
| Big move | Research | "NOVA has no price tonight", "NOVA moved 52% in a day and no listed split explains it. It has no price tonight." | Asset detail |
| First list | Research | "The first list of names is ready to read", how many names, who was left out and why, and that no daily run starts before the Owner uses it, on Agents | Agents |
| List not renewed | Research | "The list of names was not renewed", why, and that the old list goes on | Agents |
| Backup | Research | "The backup has a fault", "The check of it found that the newest backup may not be complete. Pentad itself goes on as before." | Agents |
| Price alert | Alerts | "NOVA crossed $410", "Price alert triggered"; or, when the share has split, "NOVA split 4 for 1", "Your alert at $410.00 has ended. Set a new one." | Asset detail, or the name's alerts |
| Reminder | Alerts | "Meridian Cloud: Q4 earnings", "Today, 21:15 UK" | Calendar |
| Safety | Trades | "Trading stopped", the cause | Agents |
| Device | Trades | "A device was added", "iPhone. It gets your notifications now. Not you? See the devices at the end of Notifications."; the same when one was removed. To every other device, as a safety notice | Notifications |
| Look from outside | Trades | "Pentad was not checked from outside", after 12 hours without a look from outside, once a day | Agents |
| Amounts that differ | Trades | "Two amounts in Pentad do not agree", after a nightly comparison that found it, once a night, without a figure (ADR-028) | Agents |
| Stop and Resume | Trades | "Trading stopped", "You pressed Stop all trading. Not you? Look at the devices at the end of Notifications."; "Trading is on again", "You pressed Resume with your passkey. Not you? Press Stop all trading, then look at the devices at the end of Notifications.". Once to every device, the one that pressed too, whatever the settings say. Stop pressed again within a minute tells nothing new | Notifications |
| List of names | Research | "A new list of names is in use", "The list built on 4 January: 12 in, 11 out, 1 of them held. Not you? Open Pentad and stop all trading.", after "Use this list", and when a list that was built again in the app came into force by itself. When the month's own build changed names it says the same without "Not you?", and then only with "Proposal alerts" on | Agents |
| Passkey | Trades | "A passkey was added", "A passkey reset is running", to every device that ever subscribed and whatever the settings say (ADR-018, section 2) | Settings |
| Intelligence | Alerts | "NOVA: lawsuit reported", "NOVA: high risk", "KITE: results are near" and so on: section 5 | The name's intelligence; Risks and opportunities for a sector or the market; Sources |

## 2. Requirements

- **ALR-001** · P7 · Every notification is first a row in `notifications` with a `dedupe_key`; the same event can never create two. One message has no row: the last one to a device that was just removed, which says only that.
- **ALR-002** · P7 · Push uses the Web Push standard with VAPID keys held as Worker secrets, made once by the provision script and never replaced by a later run; the app asks for permission only after the Owner turns on "Proposal alerts" or creates an alert, never on first load.
- **ALR-003** · P7 · A push shows the title and body above and nothing else: no balances, no quantities beyond the body text, no account numbers.
- **ALR-004** · P7 · A push never carries an action that trades; tapping it opens the screen in the table, where approval still takes two taps.
- **ALR-005** · P7 · A price alert is checked against the latest price every 5 minutes in US market hours for shares and every 5 minutes always for coins; "Once" fires once and ends, "Daily" at most once a London day, "Always" at most once an hour.
- **ALR-006** · P7 · An alert fires when the price crosses the target in its direction since the last check, not merely when it sits beyond it at creation.
- **ALR-007** · P7 · Reminders fire 30 minutes before the event's UK time, or at 08:00 UK when the event has only a date.
- **ALR-008** · P7 · A subscription that the push service reports as gone is removed; if no subscription is left, the Agents screen shows alerts as off.
- **ALR-009** · P7 · Safety notifications (trading that stops by itself, a reconciliation difference among the reasons, and a position without a stop) are sent even when "Proposal alerts" is off, and so is whatever tells of a fault or needs the Owner (section 3). The safety ones repeat every 30 minutes until the Owner opens the app. What is found while trading is stopped already is told as well, once for each thing until Resume. The Owner's own Stop and Resume are told once to every device, whatever the settings say, and do not repeat.
- **ALR-010** · P7 · The Notifications screen groups Today and Earlier by London day, filters by category, and "Mark all read" clears the unread count everywhere it shows.
- **ALR-013** · P7 · A share that has no stop-loss a quarter of an hour after New York has closed is told that same evening, in one notice for all such shares and once an evening, also when "Proposal alerts" is off. When every share that Pentad bought has one again, one notice says so. What could not be read is not told as missing, and not as in place again. The ten minutes that stop all trading go on counting only while New York is open (RSK-030).
- **ALR-014** · P7 · A stop-loss that was cancelled at Alpaca, and not by Pentad, is told at once while the name trades: "was cancelled at Alpaca", because nobody can tell who did it. Once an hour for a name at most. Pentad places the next one as before.
- **ALR-012** · P7 · When the sign-in session has expired, a tapped notification leads to sign-in and then to the screen it was about, not to Today.
- **ALR-011** · P7 · On an iPhone, where push needs the app on the home screen, the Agents screen's "Home screen" row shows "Installed" or how to install.

## 3. How a push goes out

Every minute the Worker looks for notices a device has not had. A device gets what came after it was added, was not read in the
app meanwhile and is less than a day old. The message is `{ id, title, body, link }`, encrypted for that one device (RFC 8291),
and goes to the push service of its browser only. The app shows it under its `id`, so a second one replaces the first.

- What fails is tried again after 1 minute, 4, 9, 16, 25 and then every 30, for a day. A safety
  notice goes before all others and is tried again after 1 minute, 2, 3, 4 and then every 5, until a phone has it or it is seen.
  Each kind of failure is one `job_runs` row an hour, with the push service's name and never the device's address.
- Safety, journal, passkey and device notices, and the one that a new list of names is in use after a tap, go to each device once also when they were already read in the app.
- A round sends at most 40 messages, shared out between the devices, so one that keeps failing never keeps a notice from another. At
  most three devices are sent to at once, those that took a message last first, and one that gives no answer gets a single try a round:
  the calls to the broker run beside it, and Cloudflare lets only six wait together.
- "Proposal alerts" off keeps back what needs nobody: proposals, ordinary fills, an evening that is complete, the weekly report, a first list, the month's own change of names. **Everything else still goes out:** safety, whatever tells of a fault or needs the Owner (an evening that wasn't whole, a big move, a name that ended, an order that ended, a list that was refused, the backup), passkeys, devices, price alerts and reminders, and any new kind but those of Intelligence (section 5). So a silent evening is never one that went wrong.
- **Notification preferences (APP-242).** The Owner may mute some kinds, or have them wait in quiet hours (UK time). Which kinds is a closed list in
  `services/worker/src/storage/notice-groups.ts`: proposals ready, blocked or soon to end, the evening run complete, the weekly report, a first list, the month's own
  change of names, price alerts and reminders. **Every other kind, a new one too, is about safety: it goes out at any hour and can't be muted.** A muted
  notice stands in the app only. One that waited goes out when the quiet hours end, if it wasn't read and is less than a day old, and so does one of a group that is turned on again. One that says a proposal is ready or about to end goes out only while that is still so, and a reminder only until its event's day is over. The hours are one set for all of Pentad, in `intel_quiet_hours`:
  any part of the Worker that wants to tell something which can wait asks `services/worker/src/storage/quiet-hours.ts`. Until the Owner has chosen, here or on Settings, nothing waits. What Intelligence tells keeps to the same hours, 22:30 to 07:00 until then, but does not come afterwards (section 5).
- "Opens the app" (ALR-009) is an answer to something the Owner did while signed in, on a page that can be seen: entering a screen, a tap,
  coming back to the app (APP-019). Everything the app reads by itself counts for nothing: a page left open on a desk is nobody looking.
- A new device is told to all others, as a safety notice, and so is a removed one. The removed one gets a last message itself, "This device was removed". At most 10 are kept. The devices stand at the end of
  the Notifications screen, each with its Remove; while there is none, nothing is shown. A device that asks again is no news.
- A safety notice that no phone has taken after 30 minutes is said on the Daily run screen and in the `warnings` of `/api/health`,
  for a week or until a phone takes a later message. Opening the app does not end it: the phone still gets nothing.
- Without the three `VAPID_` secrets nothing is sent and the app is given no key, so it does not ask for permission.

## 4. Price alerts and reminders

Every fifth minute, before the sending. Shares are looked at on weekdays from 09:30 to 16:00 in New York, coins always.

- Each alert keeps the price it was last compared with, from the moment it is made. It fires when the newest price is on the other
  side of its target. A price that is no newer than the last look counts for nothing, so a holiday fires nothing.
- A crossing within the hour, or the day, of the last notice is not told, and is not told later either: the next one is.
- With "Push notification" off, the notice is in the app only.
- A split since the last look ends the alert, whichever side its target is on: a share is worth another price now. The notice says so once. So the evening run asks for the splits of every share with an alert, one that has left the list included.
- A name that has left the list keeps its alerts. They still tell, and its Price alert screen shows them to be removed; a new one is refused.
- An alert that is removed while its price is being asked for tells nothing.
- A reminder looks its event up again when its time comes. When a newer answer names another day, the notice says that
  the date has moved. When nothing newer has been heard, it says that the date could not be confirmed. One that is more than 12 hours late says nothing.

## 5. What Intelligence tells

After each hourly look (`services/worker/src/intel/alerts.ts`, INT-061) what became known in the last 24 hours is held against the Owner's settings. A
notice says what happened, to which name, why it matters, when and where it is from. It never holds a person's name, an amount held or a balance.
A locked phone shows the same words, so a notice names no other holding than the one name it is about: a sector's says how many of its names are held, and the line about more alerts names none.

**What news is behind needs enough of it (INT-063).** `thesis`, `disagreement`, `sentiment`, `sector`, `news`, and a risk or an opportunity whose evidence holds a story, an event or another reading, are told only when at least three
different owners of sites on our list (`config/intel-news-sites.json`, standing 1 or more) point the same way within the three days in which a story counts. For one name a filing of that side does as well, or a purchase or sale of an insider that
no trading plan had set; for a sector or a market it doesn't.
`news` says how much is written and not which way it points, so a filing doesn't do: besides the three owners, the stories of the last 24 hours that known sites tell have to be three times a usual day of all sites by themselves, and at least four. The notice says what it rests on: "Rests on news from 4 known sites and 1 filing." An event that only sites report needs three known ones that tell of that very event, and a filing about something else doesn't do. What rests on too little is sent nowhere; the name's page shows the reading as always, and the next look asks
again. What rests on prices, on the mood of the coins or on insiders alone needs none of this.

**Before they are switched on they are counted (INT-064).** Every hour writes down what it would tell to somebody who changed no setting and asked for every name: the matter, its level, whether it would go to the phone and what is behind it. Nothing is sent, and what is held or chosen is not looked at. The gate of
Phase 13 prints how many by day, kind and level. Security and the Checker read three days of that first.

| Kind | Tells | Level |
| --- | --- | --- |
| `events` | a company event, from a filing or as sites report it | by its weight: moderate, elevated, high; one lower while only sites report it; critical for a bankruptcy, a delisting, a fault in the accounts or a hack that stands in a filing |
| `regulation` | an investigation, a lawsuit, an approval, a recall | the same |
| `insiders` | an open-market buy or sale that no trading plan had set | low under $100,000, moderate from there, elevated from $1 million; the last two are one higher for the chief executive and the finance chief |
| `portfolio_risk` | a risk that opened or got graver | the risk's own |
| `opportunity` | an opportunity | moderate, elevated from 50, high from 70 |
| `thesis` | the overall reading was clearly good three days ago and is below zero now | elevated; high when it is clearly bad |
| `disagreement` | the overall reading goes against the daily run's newest Buy or Sell | elevated; high from 50 |
| `sentiment`, `sector` | the overall reading, or the sector's, moved by 15 or more in three days | moderate, elevated from 25, high from 50 |
| `news` | news momentum is unusual | elevated; high from twice that |
| `earnings` | results today or tomorrow, told by day only | elevated |
| `source` | a source gives no good answer: GDELT for 3 hours, the BLS for 50, the others for 26 | elevated |

- Until the Owner changes it, every kind but `opportunity` is on, for names that are held and from `elevated`. "Pinned" is the watchlist. What was known before a kind was changed isn't told afterwards.
- The same matter is told once. It is told again when it gets graver; a new event or trade of the same kind also after 24 hours, a reading after three days.
- Of the thesis, a disagreement and sentiment only the first that applies is told about one reading.
- Quiet hours are from 22:30 to 07:00 UK until the Owner changes them. In them nothing goes to the phone, now or later, and all of it stands in Notifications. Something critical about a name that is held does go.
- At most 6 a day go to the phone, one a name and look, holdings and the gravest first. Four are for what comes, one for a line that says how many more there are, and one is kept for something critical about a holding. The rest stands in Notifications.
- They follow "Proposal alerts" like the other research notices: with it off, none goes to the phone.
