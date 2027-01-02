# States and wording that the mockup does not show

The mockup shows each screen once, full of sample data. This page fixes the wording for everything else, so the build
does not invent it. Same voice as the mockup: short, plain, no promises. `make lint-copy` reads this file.

**Less text (ADR-029).** A screen shows names, figures, states and buttons. What explains them stands behind a small "i" and opens under its
line on a tap. In this file "(i)" divides the two: what is before it is on the screen, what is after it opens.

## The four states (APP-007)

| State | Rule | Wording |
| --- | --- | --- |
| Loading | skeleton blocks in the final layout, a light going over them; after a quarter of a second the app's mark turns on them (the Owner, 31 Dec 2026). With "reduce motion" on they fade in and out instead | none |
| Empty | one line where the content would be | per screen, in `design/screens/NN-name.md` |
| Empty, with the next run | from 21:15 UK on, "tonight" becomes "tomorrow" | "The first run is tomorrow at 21:15 UK." |
| Error | only the block that failed; the rest stays usable. No answer within 15 seconds is one too. It names what is missing, and what holds all the same | "Proposals could not load" (i) "Only this did not load. An order that already waits at Alpaca, such as a stop-loss, stays in place there." For a part of a screen: "The chart could not load" |
| Offline | last saved data, marked with its date and time; changing actions disabled | "Offline. Saved 28 Dec, 21:42." ("Offline. Saved today, 21:42." on the same day). With a connection, when Pentad does not answer or its answer breaks off: "No answer from Pentad. Saved today, 21:42." And, on a disabled action, "Needs a connection." A saved answer older than 24 hours is deleted: "Offline. Nothing saved in the last day." |

Each screen is a file of its own. Until it is here, there is only the header and the bottom bar: the blocks are the screen's own. When it does not come: "Scorecard could not load",
or without a connection "Offline. This screen is not on this phone yet.", both with "Try again". On Agents
"Stop all trading" stands under it all the same, and so it does when Agents is still loading after ten seconds, with "This takes longer than usual."
Once that button was tapped, neither the screen's file nor its answer takes the question or "Sending. You can tap again." away: Agents comes
after "Keep trading", or after the stop with figures from after it, and until then "Trading is stopped" stands there. Once the app is installed, or has been open for some
seconds, every screen's file is on the phone.

On real data, a screen whose answer has nothing behind it yet shows "There is no real data here yet." A figure that is not known
is never shown as zero: Today says "—" and "No value yet" (i) "What you have in all shows here once Alpaca is connected and has answered.", then "Return not
known yet" until the first one; Menu says "Not known yet"; a pinned name without a close says "No price".
Asset detail and Advanced chart say "No price yet" and draw no line ("No prices yet." where the candles would be). They show the
last close that is final; when it is not of today, the change says its day: "+1.8% on 28 Dec".

Every price says from when it is (APP-017), and a list says it once: beside its heading stands "18:43 UK", "28 Dec, 20:59" for an
earlier day or "28 Dec close" for a day's close, of most of its prices, and under a price only where it is of another time. Prices of the last
quarter of an hour count as one time, and the oldest of them is the one that is said. A price that stands alone has it underneath. Alpaca gives no time for the prices of what is held, so Portfolio and Position say when they
were read: "Read at 21:42 UK", or "Figures of 28 Dec, 21:42 UK" when Alpaca does not answer.

When something that is watched is not as it should be, Agents says so in one amber line above the agents, the worst first: "Not normal: a stop-loss,
and 2 more" (i) all of them, one under the other. A stop-loss, a difference with Alpaca and an order without an answer come before the rest.

When the sign-in has run out, every screen shows the same page in place of its title, its choices and its figures (APP-315): Pentad's
mark in the middle of the five agents, "You are signed out.", "Pentad asks for your sign-in about once a day, so that a lost phone
does not stay open.", a "Sign in" button and "A code comes to your email. There is no password." Nothing saved stands there. An address
that belongs to no screen shows "There is no screen at this address."

The phone's back on Today says "Press back again to leave Pentad." above the bottom bar for three seconds (APP-314).

Turning "Proposal alerts" on asks the phone, and so does creating a price alert with "Push notification" on. When that fails, the
switch stays off and the reason stands under it: notifications are off for Pentad on this phone, this browser cannot show them (on
an iPhone: add Pentad to the Home Screen first), or "Pentad cannot send notifications yet." When alerts are on and this phone does
not get them, the row below says "Not on this phone" with "Turn on here", and "Not checked on this phone" where the browser still agrees and only Pentad's note of it is gone, as after a sign-out. None of this shows on the sample.

Another range on Scorecard, period on Discover or list on Market news: the choice shows at once, and the loading blocks stand under it until
its own answer is here. Figures of the choice before never stand under the new one.

## The line under the top bar (APP-262)

On Today, Menu, Portfolio, Position, Proposals, Market news and Scorecard, directly under the top bar, and it stays there with it. Of several the first of this
list, with ", and 1 more". A tap leads to where it is put right, never to the screen that is open.

| When | Shown | Colour | Leads to |
| --- | --- | --- | --- |
| trading is stopped | "Trading is stopped · You stopped it", with the cause in the words of Agents | coral | Agents |
| a holding has no working stop-loss | "No working stop-loss: NOVA", "NOVA and 2 more" | coral | Position, for several Portfolio |
| a new one is on its way | "Stop-loss is being placed: NOVA" | amber | the same |
| that is not known | "Not known whether your stop-losses work" | amber | Agents |
| the daily loss limit was reached | "Buys are stopped · Daily loss limit reached" | amber | Agents |
| no answer ever came | "Not known whether trading is stopped" | amber | Agents |

Without a new answer the last line stays, with its time: "… · at 14:02 UK". On Proposals "Next run" goes while the line is there. Portfolio marks the
name ("No working stop-loss"), and Position says "No stop-loss is working. Pentad is placing a new one." only while it is.

## The menu (APP-016)

The menu button opens the menu over the screen: "Menu", a search ("Search the menu"), then the groups with the screens that no other screen leads to, and last
"Open as a page". Its foot stays in sight: "Go to “Stop all trading”" (coral) at the left and "Sign out" at the right; while something is searched it gives way to what is found. The search also finds everyday words ("cash", "history", "stop", "security", "research") and the tabs; with nothing found
it says "Nothing in the menu by that name." That row opens Agents at that button and stops nothing by itself. The
phone's back, Escape, a tap outside and "Close menu" close it, and the screen stands as it was. The links work without an answer; the
number of unread notices, the state of the run and "Live locked" come with it.

**Sign out** is the last of its foot and the last row of Menu (APP-023). It asks "Sign out?": "This also signs you out of everything else behind
the same Cloudflare sign-in. Pentad goes on, and so do your stop-losses.", and where the phone lets Pentad notify "If notifications are on here, they still come.", "Sign out" and "Stay signed in". Then nothing of
the app is drawn or kept any more. "This phone is cleared." stands there with "Signing out.", and then one of these:

| What became of it | Shown |
| --- | --- |
| the Worker refuses | "You are signed out." "Pentad keeps nothing of yours on this phone." (i) only whether amounts are hidden, and that the browser's history still shows which screens were opened; where the phone lets Pentad notify "If notifications are on here, they still come." (i) that they end when the phone is removed at the end of Notifications |
| no connection, or Cloudflare did not end it | "You are still signed in until you do this with a connection.", "Sign out again" |
| another tab did it | nothing more |

Each has "Open Pentad", which loads the app anew. A skip that still waits for its Undo is sent first.

## Coming back to a screen

A search, a filter, a tab, a range and the chosen day are still there when the Owner comes back to a screen with the phone's back or
the back link, or loads it again; what was typed into a search is not there after loading again, because it is kept in no history. Opened anew, by a link or the bottom bar, a screen begins as it is drawn. They are kept in the
app's window only.

## Run states (Today, Menu, Daily run)

| State | Today's run row | Daily run card | Menu |
| --- | --- | --- | --- |
| scheduled | "Next run today, 21:15 UK" | "Run scheduled" | Scheduled |
| running | "Researching: 64 of 150" | "Run in progress" | Running |
| complete | "150 of 150 researched" | "Run complete" | Complete |
| degraded | "141 of 150 researched" (amber) | "Run incomplete" with the worst that was missing, "And 2 more." (i) each of the others | Incomplete |
| failed | "Last run failed" (coral) | "Run failed" with the step and a link to the last good run | Failed |

While the newest evening was a practice one (ADR-020), Today has one line under the run's row: "Practice evening: nothing
to approve" (i) "A rehearsal: Pentad does all its evening work on real prices, but with a pretend account. Nothing is bought or sold." It is not drawn in the mockup, and nothing else moves.

Results on the Daily run screen: "Buy NOVA", "2 proposals", "No trade today" with one reason ("No stock or coin passed two
checks", "Daily trade limit reached", "Trading is stopped", "US market closed: coins only").

Portfolio and Position show what the broker says. When it does not answer they show the last figures stored and say so.

| What is not known | Portfolio | Position |
| --- | --- | --- |
| anything: Alpaca is not connected | "—" and "No value yet" (i) "What you have in all shows here once Alpaca is connected and has answered."; no mix and no list of holdings | "There is no real data here yet." |
| the broker does not answer | "Figures of 28 Dec, 21:00 UK" | the same |
| the return since the start, until the trial's line has its first close | "Return not known yet" | |
| the price of a holding | "No price" on its row, "—" for the total, "A holding has no price." for the mix | "—", and "Not known" on the rows |
| what it cost, because the fills do not add up to what is held (a split, a trade made elsewhere) | "Not known" on its row | "Return not known", "Not known" for the average cost, "No line: cost not known." |
| a second close since it was bought | | "No line before the second close." |

The Scorecard counts one trial segment at a time and only final grades. What needs a word about its line stands under it in one line: "KITE, 9 Dec:
not explained" (", and 2 more") or "HELX, since 15 Dec: not comparable", in amber, else "About this line", and (i) every sentence of the table below.

| What | Scorecard |
| --- | --- |
| no trial yet | "The paper trial has not started." |
| fewer than two closes in the line | "No line before the second US close."; "—" beside Pentad and Buy & hold |
| calls that ended without a final grade | beside the hit rate: "3 without a final grade" (they count with their last grade, or as wrong) |
| a day on which money came in or went out | an amber dot on the line, and under it that this is neither a gain nor a loss |
| a day on which the records did not agree with Alpaca | an amber dot, and "Not explained" with the name and the day |
| a name that Buy & hold cannot hold | "Buy & hold, the dashed line, goes without", the name and "there was no price on the first day." |
| dividends that the account has not paid and Pentad added | "Dividends are money that companies pay to those who hold their shares. Pentad includes $20.00 of them that Alpaca has not paid. Alpaca's own figure leaves them out." |
| a new segment | its reason, behind the same "i" |

## A name that waits (Asset detail)

When only its fast rise kept a name from being bought in the newest finished run (ENG-042), a line with a clock stands where its
proposal would: "Rose too fast: waiting".

## A check without a verdict (Asset detail)

The label is "No verdict", or "No data" when there was nothing to judge. An older verdict is never shown as the new one.

When many stories of the news came close together (ADR-022), the label and the bar show the lower share, and the text ends:
"Stories within 3 hours are often one event, so at most 2 on each side count."

| Why | Wording |
| --- | --- |
| no finished run has looked at the name | "No run has looked at it yet." |
| the last run stopped before it | "The last run did not reach it." |
| the answer failed the validator | "The AI's answer did not pass its checks, so it was dropped." |
| the AI budget ran out | "The day's AI budget was used up before this check." |
| a closed day with nothing to carry over | "The US market was closed, and there was nothing recent to carry over." |
| the sheet could not be built | "Its stored data could not be read." |
| the call failed | "The AI gave no answer." |
| nothing on the sheet | "There was nothing to judge it on." |
| carried over from an earlier evening | the old text, then "From 24 Dec: the US market was closed." or "From 24 Dec: the day's AI budget was used up." |

The trend check on Advanced chart says "Pass", "Mixed" or "Fail", or "Not enough history".

## Proposal and order states

| State | Where | Wording |
| --- | --- | --- |
| awaiting approval | Proposals | "Awaiting approval" |
| blocked | Proposals list, Notifications | "Blocked" and the failed check |
| skipped | Order history is not affected; Scorecard | "Skipped by you" |
| expired | Review order, Daily run | "Expired: a newer run replaced it", "Expired: trading was stopped", "Expired: the daily loss limit was reached" or "Expired: the next evening run was due"; just "Expired" when the reason is not known |
| failed re-check | Proposals, Review order | every check that failed and every other reason, also when he comes back later, then "Nothing was sent."; it still waits on Proposals and can be approved again |
| approval run out (10 minutes) | Review order | "Confirm by 21:56 UK" while it holds; then "An approval lasts 10 minutes." and "Approve again" |
| how long a proposal waits | Proposals | "Good until tomorrow, 21:15 UK", beside "Why this trade" |
| what a stop-loss can cost | Proposals, Review order | "−$340 (0.3%)" beside "Stop-loss"; on Review order (i) "If the stop-loss sells, you lose about $340, 0.3% of the portfolio. It can be more when the price jumps over it, as it can overnight." |
| a sale to confirm | Review order | "Gain: about +$440.80 (+5.96%)" or "Loss: about …", left out when its cost is not known, and "Its stop-loss ends with the sale." when one rests |
| what an order came to | Order status | "Average price" and "Total" once something filled, "Gain" or "Loss" of a sale, and "Cash reserved" only while some is; a stop-loss that sold says "Sold by your stop-loss." |
| cash or market hours not known | Review order | "—" and "Market hours not known", never zero |
| a stop-loss that sold | Order status, history | "Stop-loss" as the order's type, on the day it sold, with "Stop price" |
| Alpaca is not connected | Agents | "Not connected" with the reason: "Not set up yet", "Alpaca did not answer", "Alpaca refused the keys", "This is not a paper account", "Alpaca has blocked this account" or "This account may sell short or borrow"; and behind the "i" of "Broker" "Last answered today, 14:05 UK" |
| an order open or something held, and no good round for 10 minutes | Agents | "Not connected" and "Pentad is not watching your orders" |
| queued | Order status, history | "Queued" |
| not yet known at the broker | Order status, history | "Checking" |
| partly filled | Order status, history | "4 of 9.895 shares" |
| ended with a part filled | Order status, history | "Rest cancelled", "Rest expired" or "Rest rejected", with "4 of 9.895 shares"; the history lists it under Filled as well |
| cancelled by the Owner, Alpaca has not said so | Order status, history | "Cancelling", and "Cancelling. It can still fill." (i) "You cancelled this order, but Alpaca has not confirmed that yet. Until it does, the order can still be carried out." |
| filled | Order status, history | "Filled" |
| cancelled | Order status, history | "Cancelled" |
| waiting for the market | Order status | "Next US session · 14:30 UK" when that is today or tomorrow in London, else with its weekday: "Next US session · Mon 14:30 UK" |
| not filled by the close | Order status | "Not filled by the close"; with a part filled "The rest was not filled by the close". A coin has no close: "Not filled: the order ran out" and "The rest was not filled" |
| an hour after the close, Alpaca still has a share order open | Notifications | "NOVA order is still open": "Its day is over, but Alpaca has not closed it. Cancel it in Alpaca's own app." |
| something is found while trading is stopped already | Notifications | "There is something else to look at", what it is, and "Trading was stopped already." Once for each thing until Resume |
| Stop or Resume was pressed | Notifications, on every device | "Trading stopped": "You pressed Stop all trading. Not you? Look at the devices at the end of Notifications." "Trading is on again": "You pressed Resume with your passkey. Not you? Press Stop all trading, then look at the devices at the end of Notifications." |
| the account may sell short or borrow now | Notifications | "A setting at Alpaca has changed": "The account may sell short or borrow now, so buying waits. Stop-losses and sales go on. Change it back in Alpaca's own app." |
| Alpaca has blocked the account | Notifications | "Alpaca has blocked the account": "No order goes out, not even a stop-loss. Look in Alpaca's own app." |
| rejected | Order status | "Rejected by Alpaca" and Alpaca's reason |
| the broker never got it | Order status, Review order | "Alpaca did not get this order." and "Send it again", which opens Review order to confirm once more |
| cancel too late | Order status | "Too late: already filled" |

## Confirmations (the only dialogs)

| Action | Title | Body | Buttons |
| --- | --- | --- | --- |
| Stop all trading | "Stop all trading?" | "Open orders are cancelled and no new trade is made. Stop-losses stay in place and can still sell." | "Stop trading" (coral), "Keep trading" |
| Resume trading | "Resume trading?" | "Pentad can propose and send paper orders again." | "Resume", "Stay stopped" |
| Cancel order | "Cancel this paper order?" | "Buy NOVA, 9.895 shares at $414.00." | "Cancel order" (coral), "Keep order" |
| Cancel a passkey reset | "Cancel the passkey reset?" | "Your passkeys and your recovery code stay as they are. Starting a reset again takes another 24 hours." | "Cancel reset" (coral), "Go back" |
| Skip proposal | none: Skip acts at once and offers "Undo" for 5 seconds | | |

## Passkeys (ADR-018)

The mockup has none of this. On Agents, "Passkeys" is a row under everything the mockup shows, so nothing in it moves. It
opens to the list ("Phone", "Added 29 Dec", "Remove"), a name and "Set up a passkey" or "Add another passkey".

| Case | Wording |
| --- | --- |
| Review order, while the phone asks | "Use your passkey. Nothing is sent yet." |
| Agents, Resume, while the phone asks | "Use your passkey." under "Trading is stopped". A failed one says "Trading is still stopped." in place of "Nothing was sent." |
| cancelled, too late, or none on this device | "Nothing was sent. The passkey check was cancelled, took too long, or found no passkey on this device. Tap again to go on." The browser gives one reason for all three |
| Confirm was answered, but with no order and not "blocked" | "Check Order history: it may have been sent." and "Open Order history" |
| the list of passkeys cannot be read, on every screen | "Passkeys could not be checked." |
| no passkey set up | the Worker's message and "Set up a passkey", which opens Agents |
| Agents, adding another | "First, a passkey you already have.", then "Now make the new one." |
| Agents, none left | "You have no passkey left." (i) "Signing in alone cannot make a new one." |
| Agents, after a restored backup | the row says "None counts"; opened: "No passkey from before counts any more. Stop works." (i) "Pentad came back from a backup, so no recovery code from before counts either. Your stop-losses at Alpaca work. The way back is in the runbook, under "No passkey left, and no recovery code", and takes a day. When you have the new recovery code from it, start the reset here." |
| Agents, when it cannot be read which passkeys count | "Cannot check"; opened: "Pentad cannot check your passkeys now. Stop works." (i) "Until it can, none of them works here: you can't confirm an order or resume trading. Your stop-losses at Alpaca still work. Try again later." |
| Removing | "Remove "Phone"?", "It can no longer confirm an order." and, for the last one, "It is your last passkey: without one, no order is confirmed and trading is not resumed." |
| A new recovery code | "Your recovery code", the code, "Save it. It is shown only now." (i) where it is safe and what it is for; "Copy" and "Download", each with one line that says where it now is and where not to put it; "Type or paste the code back" with "I have saved it"; then "Your new recovery code works. Any code you had before does not." That sentence comes only from an answer that says so; otherwise "Pentad could not confirm the new code. Keep any old code and tap again." The code cannot be selected, and is covered while the app is away |
| The code did not arrive | "The recovery code did not arrive. If the new passkey is in the list, make a new code." |
| No code typed back yet, on every screen | "You have no recovery code." (i) "Without one, losing every device locks you out. Make one in Agents, under Passkeys." |
| "Lost every device?" | "A reset takes 24 hours." (i) "Type your recovery code to start it. 24 hours later you can make a new passkey here, and you have 24 hours to do so. Until then you can still stop all trading, and you can sell in Alpaca's own app." and "Start the reset" |
| A reset, on every screen | "A passkey reset is running. Not you? Cancel it." (i) "From 30 Dec, 09:00 UK a new passkey can be made with the recovery code. Your passkeys work as before." and "Cancel reset"; once it is open "A new passkey can be made until 31 Dec, 09:00 UK. Not you? Cancel the reset." (i) where, which asks once more |
| Added or removed, for 7 days | On Agents, under Passkeys, without a tap: the Worker's own sentence and its time, for the newest of each kind (added, removed, a reset, a code), so that none hides another; then "And 2 more." (i) each of the older ones. It cannot be put away. Once on each device it also comes on whatever screen is open, one kind after another: the same sentence, its time and "Not you? Tap here.", which leads to Agents. It stands in the page, above the header, and moves it down. It goes by that tap, by a swipe to the side, or by "Close", and never by itself; a swipe up or down on it scrolls the page. A code: "Your recovery code is in force. Keep it where you can get at it without this device." for the first one ever, "A new recovery code is in force. The one before no longer works." for every later one |
| Sample data | orders ask for no passkey, and none can be made: nothing would keep it |

## Something done outside Pentad

At the top of Order history, for each thing done in the Alpaca account that Pentad did not do: "Was this you?", one sentence
of what happened, "Buying waits for your answer", and "Yes, it was me" and "No". No asks once more, as it stops
all trading: "Not me: stop trading" and "Go back". While trading is stopped, for whatever cause, the screen says "Trading is stopped." with "Open Agents".

A trade made outside stands in the history from then on, whatever the answer: "20 shares · Outside Pentad". It opens its position while the
name is held, and nothing otherwise, because Pentad has no order of its own to show.

## Notices about orders and stop-losses

What the phone's lock screen shows, where anybody can read it: the name and what happened, never an amount, a price or a
number of shares. The title is at most 40 characters and the body at most 140, so that nothing is cut off. Each body says what
happened, then what Pentad does or what the Owner can do. NOVA stands for any name. Each opens the screen in
`docs/62-alerts-and-notifications.md`.

| Case | Title | Body |
| --- | --- | --- |
| a share that is held splits at the next session | "NOVA splits on Tuesday" | "Its price and number of shares change. Pentad places a new stop-loss once Alpaca shows the new shares." |
| the listed day has come and its price has split, but the account still has the old number, as on paper | "NOVA has split, but not in your account" | "Its stop-loss now fits the new price and the old number of shares. If Alpaca changes the number later, it follows." |
| a whole session later its price has not split either | "NOVA has not split after all" | "Its price did not change on the day that was listed. Its old stop-loss is back." |
| a whole session later its price does not tell | "NOVA: was there a split?" | "Its price does not tell, and your account has the old number of shares. The lower of the two stop-losses is placed." |
| the daily loss limit is reached | "Buys stopped" | "The daily loss limit was reached. You can still sell." On the day a share split and the paper account did not follow: "The daily loss limit was reached. NOVA split today and your paper account did not follow, which is probably why. You can still sell." |
| an order that was accepted as gone is open at Alpaca | "An order for NOVA came back" | "Alpaca has it open after all. Pentad cancels it there. If it stays open, cancel it in Alpaca's own app." |
| the same, and it had filled | "An order for NOVA had filled" | "Alpaca had it after all, and it filled. It is in your records, and what you hold gets its stop-loss." For a stop-loss: "Its old stop-loss sold at Alpaca after all. The sale is in your records." |
| the same for a stop-loss that is still open | "NOVA's old stop-loss is back" | "Alpaca has it open after all, so it protects you. Cancel it in Alpaca's own app, and Pentad places its own." |
| Alpaca turned the stop-loss down twice | "NOVA has no stop-loss" | "Alpaca turned it down twice. Pentad keeps trying. After 10 minutes of trading without one, all trading stops." While trading is stopped already, the last sentence is "Trading is stopped already." |
| a holding without a working stop-loss, for another reason | "NOVA has no stop-loss" | the reason from the next table, then "Pentad keeps trying. After 10 minutes of trading without one, all trading stops." |
| Alpaca's clock and its calendar differ about New York's hours, once a day for each direction | "Alpaca says New York is closed", or "Alpaca says New York is open" | "Its calendar has it open now. Until the two agree, Pentad's stop checks ask for no share's price and sell no share. Look in Alpaca's own app whether your stop-losses are in place.", or "Its calendar has it closed now. Look in Alpaca's own app whether your stop-losses are in place." |
| a holding without a fresh price for 10 minutes while it trades | "Pentad has no fresh price for NOVA", or "Pentad has no fresh price for 3 holdings" | the names when there are several, then what this minute saw at Alpaca: "Its stop-loss at Alpaca stands."; "No stop-loss is working at Alpaca for NOVA."; "At Alpaca a stop-loss covers only 1 of 10 NOVA."; or, when Alpaca's list could not be read or the stop was placed just then, "The stop-loss of NOVA could not be checked." After all but the first: "Look in Alpaca's own app." |
| the stop-loss was changed at Alpaca: it does not cover the holding, or has another price | "Check NOVA's stop-loss" | "It was changed at Alpaca. Cancel it in Alpaca's app and Pentad places a new one." |
| the stop-loss was cancelled at Alpaca, and not by Pentad; once an hour for a name at most | "NOVA's stop-loss was cancelled at Alpaca" | "Pentad is placing a new one." |
| a share has no stop-loss a quarter of an hour after New York closed; once an evening for all names | "NOVA has no stop-loss for the next session", or "2 shares have no stop-loss for the next session" | the names when there are several, the reason from the next table when it is the same for all, then "Pentad keeps trying until New York opens. To be safe, look in Alpaca's own app." |
| a bought share is gone, nothing says it was sold, and a share stands there that Pentad never bought | "NOVA may have a new ticker" | "The account shows NEWT. Its stop-loss may not work any more, ends at the next close, and Pentad places no new one. Look in Alpaca's own app."; once Alpaca shows none "It has no stop-loss, and Pentad places no new one."; while Alpaca's orders can't be read "Its stop-loss could not be read, and Pentad places no new one."; where the account may sell short or can't be read "Pentad cancelled its stop-loss, because the account may sell short, and Pentad places no new one." |
| the same, in an account that may sell short or can't be read, and the stop-loss is still open a round after it was cancelled | "NOVA's stop-loss could not be cancelled" | "The account no longer shows the share and may sell short. Pentad keeps trying. Cancel it in Alpaca's own app." |
| every share has one again after that | "Stop-losses are in place again" | "Alpaca shows one for every share that needs one." |
| Alpaca's list of orders cannot be read, from the second minute in a row; once for the account, not for each name | "Stop-losses could not be checked" | "Alpaca is not answering. Your stop-losses may still be in place. After 10 minutes of trading like this, all trading stops." |
| a confirmed sale fails a check at the opening | "NOVA sale is waiting" | the failed check, then "Pentad tries again until the market closes. The stop-loss stays." |
| it could not leave by that session's close | "NOVA sale was not sent" | "It could not be sent before the market closed. The stop-loss stays. To sell, wait for the next proposal or use Alpaca's app." |
| the stop-loss could not be moved out of the way | "NOVA sale was not sent" | "Its stop-loss could not be moved out of the way. Open the order to send it again." |
| an order filled at Alpaca, and its fills have not been listed for 10 minutes | "NOVA filled, but not listed" | "The order has filled at Alpaca, but its fills cannot be read. Pentad keeps trying. Look at it in Alpaca's own app." |
| Alpaca never got a confirmed order | "NOVA sale was not sent", "NOVA buy was not sent" | "Alpaca did not get it. Open the order to send it again." |

The day in the first title is the weekday, not "tomorrow": the notice may be read after midnight. "The stop-loss stays" is
said only when one is resting.

| Why there is no working stop-loss | Sentence |
| --- | --- |
| a split may be under way | "A split may be under way, so the right price is not known." |
| the number held is not what the records say, and neither a trade nor a listed split explains it | "The number held changed and nothing explains it yet." |
| Alpaca does not show the stop, or did not keep it | "Alpaca does not show it as open." |
| Alpaca did not answer, or the stop did not reach it | "Alpaca has not answered." |
| part of the buy is still open | "Part of the buy is still open." |
| the holding is too small for one | "The holding is too small for Alpaca to take one." |
| anything else | "It could not be checked." |

## A change without an answer

| Case | Wording |
| --- | --- |
| approve, confirm, skip or cancel: no answer in 15 seconds | "No answer came back. Try again: the same tap is never done twice." |
| stop or resume: no answer | "We couldn't confirm it. Tap again." The button works while an earlier tap is still running |
| too many in a minute | "Too many changes in a minute. Nothing was changed. Wait a moment, then tap again." |
| Resume, but there is a newer stop | "There is a newer stop, so trading is still stopped." |
| the Worker is set up wrongly (`not_configured`), on any screen | the Worker's own message, "Try again" and "Stop all trading" |
| sent from another address | "Pentad did not accept this from here. Nothing was changed. Open the app at its own address and try again." |

"Trading is stopped" is shown only from an answer or a read that carries the state, never from the tap.
When it was not stopped, the reason stays until the next tap, whatever loads meanwhile; "You are signed out" has "Sign in" under it.

## Kill switch on

When the Agents screen's answer does not come, "Stop all trading" stays, and "Resume trading" is never offered there.

Agents: a card above the list, "Trading is stopped", with the cause ("You stopped it at 21:50", "The account
did not match Alpaca") and "Resume trading". When a difference with Alpaca stopped it, a second card stands under it:

| State | What it says |
| --- | --- |
| something differs | "The account does not match" (i) what accepting does and when they were last compared; a line for each ("Cash: Alpaca has $0.01 less.", "NOVA: Alpaca has 1 share more."); "NOVA gets no new stop-loss by itself." when a holding differs, else "Trading stays stopped until you resume it."; and "Accept Alpaca's figures" |
| the phone asks | "Use your passkey. Nothing is accepted until you do." |
| accepted | "Accepted. You can resume trading now." Trading stays stopped until then. |
| the figures moved meanwhile | "The figures have changed. Look at them again. Nothing was accepted.", with the new ones |
| the last comparison did not finish, is older than two minutes, or was the first to find it | no such button; "Nothing can be accepted yet." (i) "These figures are not fresh, or not settled yet, so nothing can be accepted now. Pentad waits until that is clear." and "Look again" |
| an order that Pentad has open and Alpaca does not list | "NOVA: Alpaca does not list an order that Pentad has open." While it may still fill: "Nothing can be accepted yet." (i) "The order may still fill, or have filled. Pentad keeps asking.", and no button |
| the same, once Alpaca has said twice that it has no such order | (i) what accepting does, and what happens if it turns up after all: "Pentad tells you, and cancels it unless it is a stop-loss." The button is "Take it off Pentad's records"; beside figures it goes with "Accept Alpaca's figures" |
| an order that has ended in Pentad's records and is open at Alpaca | "NOVA: Alpaca has an order open that has ended in Pentad's records.", "Two stop-losses for NOVA at Alpaca? Cancel the older one there.", "Nothing can be accepted yet." (i) "Alpaca has an order that Pentad's records say is over. Pentad cancels a buy or a sale there by itself. It leaves an old stop-loss alone: if Alpaca shows two for the same stock or coin, cancel the older one there. Nothing can be accepted until then.", and no button |
| the Worker says that the last comparison found nothing | "Everything matches again" (i) when they were last compared |
| nothing is listed, and the Worker does not say so, as just after accepting | "Being compared with Alpaca" (i) when they were last compared, and "Pentad compares again within a minute."; "Look again" |
| it cannot be read | "The difference could not be read" (i) "Trading stays stopped until you resume it."; "Look again" |

Proposals: "Trading is stopped." with "Open Agents". Review order and Confirm are unavailable.

## A new list of names waits (ENG-006)

Agents: a card above the list of agents, only while a list waits or while there is none at all, and never on the sample. It is not drawn in the mockup.

| State | What it says |
| --- | --- |
| a list waits | "A list of 150 stocks is ready" (i) how many from where and when it was built, "9 stocks come in, 9 go out.", "Until you use it, Pentad goes on with the old list."; then a line for each group with how many are in it, "Comes in", "Goes out" and "Left out", which a tap opens: a line for each name with its mark, symbol and name, or why it was left out; "Use this list" and "Build it again" |
| a held name goes out | in amber: "You hold MERI, which goes out." (i) "It stays in your portfolio with its stop-loss and can still be sold. Pentad buys no more of it." |
| "Use this list" | asks once more with the same figures and the held names: "Use this list?", "Not now". No passkey |
| used, or a list that was built again changes so few names that it comes into force by itself | "The new list is in force" (i) "New on it: 3. No longer on it: 2.", until the screen is left |
| a build that was asked for has failed | its reason from the Worker, in amber, and (i) "Nothing has changed: Pentad goes on with the list it has." when nothing waits |
| there is no list at all | "There is no list of stocks yet" (i) "Pentad only looks at the stocks and coins on its list. Until there is one, it can't start its evening work." and "Build the first list"; after a build that failed its reason, and "Build it again" |
| the first one is being built | "The first list is being built" and the same as below |
| the first list | (i) "Until you use it, Pentad has nothing to research."; the groups are "US", "Other countries", "Coins" and "Left out" |
| it has waited more than three days | "It is too old to use" (i) "It has waited more than three days, so what it says may no longer be right."; "Build it again" |
| a new one is being built | "A new list is being built" (i) "It shows here when it is ready. That takes a few minutes: you can leave this screen.", a bar and "143 of 286 companies read". The card asks again by itself every 5 seconds |
| no build is left | "All three builds of today are used." |
| the Worker refuses | its own sentence, and the list is read again |
| it cannot be read | "The list of stocks could not be read." The rest of the screen stays |

## Buys stopped after a loss day (ADR-016)

Agents: a card above the list, "Buys are stopped", "Daily loss limit reached" and (i) "The 2% daily loss limit was reached: you lost that much in one
day, so nothing more is bought for now. You can still sell. Buying starts again when tomorrow's evening run has finished." There is no button: only that run ends it. Proposals: waiting buys
show as expired; sells work as usual. The 2% is the limit in force. After midnight the card says "tonight's" for
"tomorrow's".

## Wording that follows the data sources (APP-014)

| Place | X off (default) | X on |
| --- | --- | --- |
| Agents, Sentiment, behind the title's "i" | "reads the news and weighs what speaks for and against" | "reads posts on X and weighs what speaks for and against" |
| Proposals and Asset detail, Sentiment reason | "62% bullish in the news" | "62% bullish on X" |
| Agents, third risk-limit row | "AI budget" with "$6/day" | "X data budget" with "$2/day" |

Where neither X nor news may be read, its row says "Not in use". The words for Fundamentals there go by what its agent may be given: "looks at the company itself: its
results and official filings" while no source of earnings dates and analysts may go to the model, as on real data today, and "looks at the company itself: its
results, what analysts changed and its news" on the sample. The mockup's short notes of the five agents are in plain words since 2 January 2027 (ADR-029).

## Paper and live wording (APP-012)

| Place | Paper | Live (after Phase 10) |
| --- | --- | --- |
| Header pill (from the answer's `mode`; empty while the first answer loads, "Mode unknown" if none came) | "Paper mode" with a lime dot | "Live" with a coral dot |
| Menu card | "Paper portfolio" | "Portfolio" |
| Proposals button | "Approve paper trade" | "Approve trade" |
| The same while a check fails: outlined, never lit | "Try to approve again" | the same |
| Review order button | "Confirm paper order" | "Confirm order" |
| Order status button | "Cancel paper order" | "Cancel order" |
| Account | "Alpaca paper" | "Alpaca" |
| Proposals footnote | "Paper mode · No real money moves" | "Live · Real money" |
| Review order footnote | "No real money moves." | "This uses real money." |
| Agents, broker | Paper selected, "Live locked" | Live selected |

## Hidden amounts

The eye on Today hides the Owner's money on this device, on every screen: amounts read "••••"; what an
order costs, percentages and market prices stay. The choice is remembered on the device only.

## Numbers and dates (APP-008)

Dollars with separators and two decimals ("$4,096.53"), whole dollars only where the mockup has them (Today's value,
"$4,097"). Percentages with a sign and a true minus ("+1.8%", "−2.9%"). Share quantities to three decimals when
fractional ("9.895 shares"), coins as "units". UK time as "21:42", with "UK" where a time could be misread. Dates as
"28 Dec", with the year only when it is not this year.
