import type { Topic } from '../articles.ts';
import { F } from '../facts.ts';

export default {
  id: 'safety', title: 'Stay in control', sum: 'Stop everything, and what to do when something is wrong', icon: 'shield-check',
  articles: [
    {
      id: 'stop-all-trading', title: 'Stop all trading', sum: 'One button. It works without a passkey, also when much else is down.', open: ['Agents', '/agents#stop'], words: 'stop everything kill switch emergency halt pause panic resume',
      text: `
1. Open [Agents](/agents#stop) and tap **Stop all trading**.
2. Tap **Stop trading**.
3. Wait until the screen says **Trading is stopped**. If no answer comes, tap again.

## What it does
- It cancels every open order that isn’t a stop-loss, also a sale that is waiting.
- It ends every proposal that waits.
- Nothing new is proposed, approved or sent.

## What it doesn’t do
It sells nothing. What you hold stays, and so do the stop-losses, which can still sell.

[Sell at Alpaca](how-something-is-sold) if you want to get out.

## Go on again
Tap **Resume trading** on Agents and use your passkey. Stopping is easy on purpose; going on takes a finger. If you don’t know why it stopped, find out first.

When in doubt, stop.
`,
    },
    {
      id: 'when-pentad-stops-itself', title: 'When Pentad stops by itself', sum: 'Five things that end all trading until you have looked.', words: 'stopped by itself automatic cause reason reconciliation rejected overspend journal',
      text: `
A card on Agents says why.

| “The account did not match Alpaca” | cash or holdings are not what Pentad’s records say. See [When the account doesn’t match](when-the-account-does-not-match)
| “Alpaca rejected two orders in a row” | something is wrong with the account or the orders. Look at the reason in Order history
| “An order cost more than its maximum” | that must never happen, so nothing else goes out
| “A position had no working stop-loss” | for ${F.noStopMinutes} minutes of trading. See [The stop-loss](the-stop-loss)
| “Pentad’s records did not add up” | the records don’t add up in themselves
| “You stopped it” | that was you, or somebody with your phone

It also stops when you answer “No” to [Was this you?](was-this-you).

Pentad never resumes by itself. Read the cause, put it right, then tap **Resume trading**.
`,
    },
    {
      id: 'the-daily-loss-limit', title: 'The daily loss limit', sum: `After a loss of ${F.dayLoss} in one day nothing more is bought.`, words: 'daily loss limit buys stopped bad day fall',
      text: `
When your account has lost ${F.dayLoss} since the close before, Agents says **Buys are stopped**. Open orders to buy are cancelled, and proposals to buy end.

You can still sell, and your stop-losses work. This is no full stop: it only keeps you from buying into a falling day.

It ends by itself when the next day’s evening run has finished. There is no button for it, and it holds even if the price comes back an hour later.
`,
    },
    {
      id: 'when-the-account-does-not-match', title: 'When the account doesn’t match', sum: 'Pentad’s records and Alpaca say different things. Trading waits for you.', about: ['39'], open: ['Agents', '/agents'], words: 'difference reconciliation mismatch accept alpaca figures cash holding',
      text: `
Pentad compares its records with Alpaca after every order, every ${F.compareMinutes} minutes while New York is open, and every ${F.compareCoinMinutes} minutes while you hold a coin. If something differs twice in a row and nothing explains it, all trading stops.

1. On Agents, look at the lines under **The account does not match**. They say what differs, such as cash or the number of shares.
2. Open Alpaca’s own app and look whether its figure makes sense to you.
3. If you know why, tap **Accept Alpaca’s figures** and use your passkey. From then on Pentad goes by those.
4. Then tap **Resume trading**.

If the number of shares changed, look at their stop-loss in Alpaca’s own app: Pentad places no new one by itself. If there are two, cancel the older one there.

If you don’t know why, accept nothing. Somebody else may be in your account at Alpaca: change its password first.

**Nothing can be accepted yet.** means that the figures are still moving. Wait a minute and look again.

{/reconciliation}[Reconciliation](/reconciliation) shows the last comparison at any time. It is for reading only.
`,
    },
    {
      id: 'was-this-you', title: '“Was this you?”', sum: 'Something happened in your Alpaca account that Pentad didn’t do.', open: ['Order history', '/orders'], words: 'was this you outside pentad trade deposit transfer manual unknown',
      text: `
You sold something in Alpaca’s own app, or paid money in? Pentad notices and asks at the top of [Order history](/orders). Until you answer, it buys nothing.

- **Yes, it was me**: it goes into the records and everything goes on.
- **No**, then **Not me: stop trading**: all trading stops. Then change your password at Alpaca, replace the API key there, and look for anything else you didn’t do. Pentad waits until it has the new key.

Money you pay in counts neither as a gain nor as a loss.
`,
    },
    {
      id: 'your-risk-today', title: 'Your risk today', sum: 'How much of each limit is used, and whether buying is open.', about: ['37'], at: '/risk', open: ['Risk dashboard', '/risk'], words: 'risk dashboard limits used buying open',
      text: `
[Risk dashboard](/risk) answers one question: may Pentad buy at the moment? **Buying is open** means yes. **No buy passes now** has the reason below it.

Under **Limits** stands how much of each is used: the largest holding, today’s loss, today’s new trades, and your cash.

If something couldn’t be read, it says so. Not known is never shown as fine.
`,
    },
    {
      id: 'is-everything-protected', title: 'Is everything protected?', sum: 'Each holding beside the stop-loss that works for it.', about: ['38'], at: '/protection', open: ['Position protection', '/protection'], words: 'protection stop loss holding protected confirmed',
      text: `
[Position protection](/protection) goes through your holdings one by one. For each it says two things:

| **At Alpaca** | whether a stop-loss rests there. Only **Confirmed** counts. **Sent, not confirmed** is no protection yet
| **Watched by Pentad** | whether Pentad itself looks at the price and would sell

**None** always needs a look. The harmless cases say something else: “Being sold now”, or “Too small to need one”.
`,
    },
    {
      id: 'what-went-wrong', title: 'What went wrong, step by step', sum: 'One page for each incident.', about: ['40'], at: '/incidents/1', open: ['Notifications', '/notifications'], words: 'incident what happened over seen',
      text: `
A message about safety leads to its incident. The page says what set it off, what it touches, what Pentad did, and two times: when it was seen, and when it was over. **Not yet** means that it is still going on.

Reading it ends nothing. If you have to do something, the page leads to where that is done.
`,
    },
    {
      id: 'the-broker', title: 'The broker, Alpaca', sum: 'Who holds the money, and whether it answers.', about: ['44'], open: ['Agents', '/agents'], words: 'alpaca broker account connected not connected keys blocked pentad is down',
      text: `
Your money and your shares are at Alpaca, a US broker, never at Pentad. Pentad sends orders there and reads the account.

On Agents, **Connected** means that Alpaca answered in the last minutes. If it says something else, read what stands there: some warnings hold back everything, others only purchases. A stop-loss that rests at Alpaca can still sell. For shares Pentad has to place it again after each close.

{/account}[Broker and account](/account) says more: what the account may do, when Alpaca last answered, and what the last comparison found. The account’s number is never shown.

! If Pentad is ever down and you want out, open Alpaca’s own app. [How something is sold](how-something-is-sold) has the steps. Keep its sign-in in a safe place.
`,
    },
    {
      id: 'lost-phone', title: 'You lost your phone', sum: 'Seven steps, from another device, in this order.', words: 'lost stolen phone theft new phone security hacked',
      text: `
1. __Lock the phone__ from its maker’s site: Find Hub for Android, Find My for iPhone.
2. __Change the password of your email__ and sign out its other devices. The code for signing in to Pentad goes there, so this comes before Pentad itself.
3. __End the sign-ins.__ In Cloudflare’s dashboard open Zero Trust, Team & Resources, Users. Tick yourself, then Action, Revoke. Without this a phone that is signed in stays so for up to ${F.signInHours} hours.
4. Sign in to Pentad on another device and press [Stop all trading](stop-all-trading).
5. On Agents, under Passkeys, tap **Remove** beside the lost phone’s passkey, and beside any other you don’t know.
6. At the end of [Notifications](/notifications), remove the phone from the devices.
7. Look through Order history, and through Alpaca’s own app, for anything you didn’t do. Then resume.

If Alpaca, Cloudflare or GitHub was signed in on the phone too, end those sign-ins and change those passwords as well.

With a new phone, sign in and [make a passkey](passkeys) for it. The phone may bring the old one back with your Google or Apple account. You removed that one, so it no longer counts.

## Was the only passkey on that phone?
Then you can’t resume, or make a new one, before you have used your recovery code. It takes a day. See [You lost every passkey](lost-every-passkey).
`,
    },
    {
      id: 'lost-every-passkey', title: 'You lost every passkey', sum: 'Your recovery code brings you back, after a day.', open: ['Agents', '/agents'], words: 'lost passkey reset recovery code locked out new device 24 hours',
      text: `
1. Sign in and open Agents, Passkeys. Tap **Lost every device?**
2. Type your recovery code and tap **Start the reset**.
3. Wait ${F.resetHours} hours. A line on every screen says that a reset is running.
4. Then make a new passkey there, with the same code. You have another ${F.resetHours} hours for that.

Meanwhile **Stop all trading** works, your stop-losses work, and you can [sell at Alpaca](how-something-is-sold).

! You see that a reset is running and you didn’t start it? Tap **Cancel reset** at once. Whoever started it has your recovery code, and the code still works.

Then change the password of your email and [end the sign-ins](lost-phone). With a passkey you still have, make a **New recovery code** and throw the old paper away.

If you have a passkey left, you don’t need this: add the new device with it, right away.
`,
    },
    {
      id: 'your-sign-ins', title: 'Your sign-ins and keys', sum: 'Which passkeys exist, and when each was last used.', about: ['45'], at: '/security', open: ['Security', '/security'], words: 'security passkeys last used sign out sessions',
      text: `
[Security](/security) shows each passkey, when it was added, and when and for what it was last used. Look for one you don’t know, or for a time at which you did nothing.

You change passkeys on Agents, not here. **Sign out** clears this phone.
`,
    },
    {
      id: 'not-normal', title: '“Not normal” on Agents', sum: 'What each warning means, and whether you have to do anything.', open: ['Agents', '/agents'], words: 'not normal warning amber fault problem watchdog backup provider',
      text: `
Pentad watches itself. When something isn’t as it should be, an amber line on Agents names it.

## Look at once
| a stop-loss | a holding may be without protection. See [The stop-loss](the-stop-loss)
| the comparison with Alpaca | it hasn’t worked, or it found something. See [When the account doesn’t match](when-the-account-does-not-match)
| an order without an answer | open it in Order history, and compare with Alpaca’s own app
| the amounts on the screens | two of them disagree. Trust Alpaca’s own app until that is gone
| Pentad’s records | something in them doesn’t add up
| the check of your orders | Pentad isn’t watching them at the moment. Stop-losses that rest at Alpaca can still sell, those for shares until New York closes

## Look in the evening
| the daily run | it is late, or had a fault
| prices were missing in the last run | those stocks and coins have no new verdict
| a data provider | somebody we get figures from doesn’t answer
| what the AI cost on the last evening | it was more than usual, and still within the limit

## Nothing for you to do
| the daily copy of the database | the last backup is late
| the check of the app from outside | the look from another place hasn’t come
| Pentad is not watching itself | the watching itself has stopped. If it stays for a day, somebody has to look into it
`,
    },
    {
      id: 'when-a-screen-does-not-load', title: 'When a screen doesn’t load', sum: 'What each short sentence means, and what to try.', words: 'could not load error offline try again nothing saved broken blank update',
      text: `
| “Could not load”, after the name of what is missing | only this did not load: an order that already waits at Alpaca stays in place there. Tap **Try again**. If it stays, wait a few minutes
| “Offline. Saved” with a time | no connection. These are older figures, and nothing can be sent
| “No answer from Pentad. Saved” with a time | the same older figures, but your connection is fine. Try again in a minute
| “You are signed out.” | tap **Sign in**. See [Sign in](sign-in)
| “There is no real data here yet.” | the first evening hasn’t been
| “This has changed.” | there is something newer. Tap **Load it**. What you were reading doesn’t move by itself
| “Too many changes in a minute.” | nothing was changed. Wait a moment, then tap again

After an error **Stop all trading** is still there, on Agents. It needs nothing but your sign-in and a connection.

If the whole app seems stuck, close it fully and open it again. That also brings the newest version.
`,
    },
    {
      id: 'is-everything-working', title: 'Is everything working?', sum: 'Prices, research, broker and messages, each by itself.', about: ['47'], at: '/system', open: ['System health', '/system'], words: 'system health status working down last success',
      text: `
[System health](/system) lists the parts of Pentad, and for each when it last worked. One part can be down while the others go on: without prices there is no new research, but a stop-loss that rests at Alpaca can still sell.
`,
    },
    {
      id: 'who-changed-what', title: 'Who changed what', sum: 'Everything you did and everything the system changed.', about: ['49'], at: '/audit', open: ['Audit trail', '/audit'], words: 'audit trail log changes history who',
      text: `
[Audit trail](/audit) lists changes with their times: approvals, stops, passkeys, limits, lists of stocks. Nothing in it can be edited or removed, not by you either.

Use it when you want to know whether it was you.
`,
    },
  ],
} satisfies Topic;
