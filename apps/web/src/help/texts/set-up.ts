import type { Topic } from '../articles.ts';
import { F } from '../facts.ts';

export default {
  id: 'set-up', title: 'Set it up', sum: 'Passkeys, the recovery code, messages and your lists', icon: 'lock',
  articles: [
    {
      id: 'passkeys', title: 'Make two passkeys', sum: 'Your finger, your face or your phone’s code confirms every order.', open: ['Agents', '/agents'], words: 'passkey fingerprint face id finger security confirm biometric device',
      text: `
A passkey is how Pentad knows that it is really you. It asks for one when you confirm an order, resume trading after a stop, accept Alpaca’s figures, add a passkey or ask for a new recovery code. There is nothing to remember: you use the phone’s own lock.

## The first one
1. Open [Agents](/agents). At the bottom, beside **Passkeys**, tap **Set up**.
2. Give this device a name, such as “Phone”.
3. Tap **Set up a passkey** and use your finger, your face or the phone’s code.
4. Pentad now shows your [recovery code](recovery-code). Save it before you go on.

## The second one
Make it on another device, such as your computer. If one is lost, the other still works.
1. Sign in to Pentad there and open Agents, Passkeys.
2. Tap **Add another passkey**. It first asks for one you already have: choose your phone and follow what the computer shows.
3. Then make the new one.

! Whoever knows your phone’s code can use the passkey on it. Choose a code that nobody around you knows.

## Take one away
Tap **Remove** beside its name. That asks for no passkey, so that you can do it in a hurry. It can then no longer confirm anything. Pentad tells you about every passkey that is added or removed, on every screen, for ${F.passkeyNoticeDays} days. If it wasn’t you, press [Stop all trading](stop-all-trading) and remove the one you don’t know.
`,
    },
    {
      id: 'recovery-code', title: 'Keep the recovery code safe', sum: 'It is the only way back when every device is gone.', open: ['Agents', '/agents'], words: 'recovery code backup paper lost write down copy download password manager',
      text: `
The code is shown once, right after your first passkey. Pentad keeps no copy that could be read, so save it there and then.

1. Tap **Copy** and paste the code into a password manager, or write it on paper. **Download** saves it as a small file.
2. Put it back in under **Type or paste the code back**.
3. Tap **I have saved it**. Only now does the code work.
4. Check that you could read it without your phone.

! Take no photo and put it in no notes app. Whoever has both the code and your email can start a reset.

## If the code is lost
Open Agents, Passkeys and tap **New recovery code**. The old one stops working once you have typed the new one back.

## What it is for
With the code and your sign-in you can make a new passkey when every device is lost. That takes ${F.resetHours} hours on purpose, so that you have time to stop somebody else who tries it. See [You lost every passkey](lost-every-passkey).
`,
    },
    {
      id: 'turn-on-messages', title: 'Turn on messages', sum: 'So that you hear of a proposal the same evening.', open: ['Agents', '/agents'], words: 'notifications push alerts turn on permission allow phone',
      text: `
1. On an iPhone, [put Pentad on the Home Screen](install) first and open it from there.
2. Open [Agents](/agents) and turn on **Proposal alerts**.
3. When the phone asks, allow notifications.

Each phone or computer is turned on by itself. If Agents says **Not on this phone** or **Not checked on this phone**, tap **Turn on here**.

## What you get
Proposals, the evening run, orders that fill or end, price alerts and reminders you set. A message shows the stock or coin and what happened, never your balance, and you can’t trade from it. See [Messages](messages).

## If you turn it off
Messages about safety still come: trading that stopped, a holding without a stop-loss, a new passkey. Those can’t be turned off. Price alerts and reminders come too, because you set each of them yourself.

## If the phone refuses
“Notifications are off for Pentad on this phone” means that the phone itself blocks them. Allow them, then try again.

| iPhone | Settings, Notifications, Pentad
| Android | open Pentad in Chrome, then the three dots, Site controls, Permissions, Notifications
`,
    },
    {
      id: 'the-list-of-names', title: 'Choose the list of stocks', sum: 'Pentad only researches and buys what is on this list.', open: ['Agents', '/agents'], words: 'universe list names stocks coins build monthly 150 companies which',
      text: `
The list has ${F.names} stocks and coins: ${F.us} US shares, ${F.global} companies from other countries and ${F.coins} coins. Code picks the ones that are traded the most, out of a fixed pool of ${F.poolShares} companies and ${F.poolCoins} coins. Until you have used a first list, no evening run starts.

## The first list
1. Open [Agents](/agents) and tap **Build the first list**. It takes a while, and you can leave the screen.
2. When it is ready, a card says so. Its “i” shows every stock and coin, and those that were left out for another reason than size.
3. Tap **Use this list**.

If you don’t like it, tap **Build it again**. That works up to ${F.buildsADay} times a day, and less often when the SEC was asked for a lot that day. A list that waits more than ${F.listDays} days is too old to use.

## Every month
On the first Saturday of the month Pentad builds the list anew. A small change comes into force by itself and you are told. When more than ${F.listChange} of it would change, Pentad keeps the old list and tells you. A list waits for you on Agents only when it is the first, or when the way of ranking was changed.

## When a stock or coin you hold goes out
It stays in your portfolio with its stop-loss, is still researched, and can still be sold. Pentad only buys no more of it.
`,
    },
    {
      id: 'watchlist', title: 'Pick your watchlist', sum: `The stocks and coins you follow, up to ${F.followed}.`, about: ['06'], open: ['Watchlist', '/watchlist'], words: 'star pin pinned favourites add follow five slots reorder swap',
      text: `
Your watchlist holds the stocks and coins you want to keep an eye on. Pentad researches all ${F.names} every evening whether they are on it or not, and it can propose any of them.

1. Open [Watchlist](/watchlist) and tap **Add stocks and coins**.
2. Tap the star beside one to add it. A filled star means that it is on your list. Tap it again to take it off.
3. The star at the top of a stock's own page does the same.

The first ${F.slots} are special: the portfolio manager always looks at them in the evening. To choose which ${F.slots}, use **Swap** or **Reorder** on [Watchlist](/watchlist), then tap **Save watchlist**. The one you swap out stays on your watchlist. The change counts from the next evening run.

Taking one off the list sells nothing.

{/lists}Do you want more lists than one? See [Saved lists](saved-lists).
`,
    },
  ],
} satisfies Topic;
