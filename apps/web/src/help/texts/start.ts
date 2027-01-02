import type { Topic } from '../articles.ts';
import { F, ON } from '../facts.ts';

export default {
  id: 'start', title: 'Get in', sum: 'What Pentad is, how to sign in, and where things are', icon: 'home',
  articles: [
    {
      id: 'what-pentad-does', title: 'What Pentad does', sum: 'Five agents research the market every evening. You decide about every trade.', words: 'about introduction overview begin',
      text: `
Pentad looks at ${F.names} stocks and coins every evening: the ${F.us} US shares traded the most, ${F.global} companies from other countries that trade in New York, and ${F.coins} coins. It may then propose a trade. Nothing is bought until you say yes.

## One evening, in short
1. At ${F.runTime} UK the evening run begins. It reads the day’s prices and what the companies have reported.
2. Three agents check every stock and coin: the company, ${ON.news ? 'the news' : 'the news (not in use yet)'} and the trend of its price.
3. The fourth agent, the portfolio manager, picks the few that may be worth a trade.
4. The fifth, the risk gate, holds each idea against your limits. It is plain code, and no agent can overrule it.
5. You get a message. You read the reasons, then approve or skip.
6. Later Pentad checks whether each call was right, and shows you the wins and the losses alike.

## Start here
Work through this help from the top. Each article ends with the next one, from signing in to judging the results. It takes about half an hour, and you can stop anywhere: what you have read gets a tick.

Next to know: it starts with [practice money](modes), and it is [not financial advice](how-far-to-trust-it).
`,
    },
    {
      id: 'sign-in', title: 'Sign in', sum: 'No password and no sign-up: a code comes by email.', words: 'login log in register account code email password sign up signed out',
      text: `
Pentad has one user: you. There is nothing to sign up for and no password to remember. Only your email address is let in.

1. Open Pentad’s address, or tap its icon on your phone.
2. Type your email address on the sign-in page and ask for the code.
3. Open the email, copy the code and type it in.
4. Pentad opens on Today.

## No code came
- Look in the junk folder.
- Check the address you typed. For any other address the page still says that a code was sent, but none is.
- Ask for a new code and use the newest email. An old code stops working after a few minutes.

## How long it lasts
A sign-in lasts ${F.signInHours} hours, sometimes a little more. After that a screen says **You are signed out.** Tap **Sign in** and do the same again.

Signing in alone never sends an order. For that Pentad asks for your [passkey](passkeys) as well.

## Sign out
**Sign out** stands at the foot of the menu, at the right. It clears what Pentad keeps on this phone, all but the choice to hide amounts, and signs you out of whatever else you open through the same sign-in page.
{/shortcuts}
{/shortcuts}Your shortcuts and searches on this phone go too.

Your stop-losses go on working. Messages still come to the phone until you remove it at the end of [Notifications](/notifications).
`,
    },
    {
      id: 'install', title: 'Put Pentad on your phone', sum: 'It then opens like any other app. An iPhone needs this before it can get messages.', open: ['Agents', '/agents'], words: 'install home screen icon app store iphone android download pwa',
      text: `
Pentad is not in an app store. You add it from the browser, and it updates by itself.

## Android
1. Open Pentad in Chrome and sign in.
2. Open the browser’s menu, the three dots.
3. Choose “Install and create shortcut”, then “Install”. An older Chrome says “Install app”.

A shortcut alone isn’t enough: it opens in the browser.

## iPhone
1. Open Pentad in Safari and sign in.
2. Tap the Share button. In the newest Safari tap the page menu button first.
3. Choose “Add to Home Screen”, leave “Open as Web App” on, and tap “Add”.
4. Open Pentad from the new icon, and sign in once more: the icon keeps its own sign-in.

## Check it
Open Pentad from its icon and look at [Agents](/agents). Beside **Home screen** it says **Installed**. If it doesn’t, **How to install** there shows these steps again.

Without a connection the app still opens, with what it saved in the last ${F.offlineHours} hours. This help is always there.
`,
    },
    {
      id: 'find-your-way', title: 'Find your way around', sum: 'The bar at the bottom, the menu, and the little “i”.', about: ['02', '23'], open: ['Menu', '/menu'], words: 'navigation menu tabs bottom bar hamburger back arrow info search',
      text: `
## The bar at the bottom
| **Today** | your value, what waits for you, and three lists: your watchlist, all stocks and coins, and your portfolio
| **Proposals** | trades that wait for your yes or no
| **News** | stories about your stocks and coins, and the calendar
| **Scorecard** | how well it is going, compared with doing nothing
| **Agents** | the five agents, your limits, your passkeys, and **Stop all trading**

## The top of the screen
- The three lines open the menu. It has the main screens, the way to **Stop all trading** and **Sign out** at its foot, and a search that finds every screen: type an everyday word such as “cash” or “history”.
- The label shows the [mode](modes): practice money or real money. It is on every screen.
- The bell has your messages. A dot means that there is something new.
- On other screens an arrow takes you back. On Today your phone’s own back asks once before it closes Pentad.

## The little “i”
Screens say little on purpose. Where more is worth knowing there is a small “i”. Tap it and the explanation opens under the line. Tap again and it closes.

{/shortcuts}## Your own shortcuts
{/shortcuts}Under **Manage shortcuts** you choose the screens that stand at the top of the menu, on this phone.
`,
    },
    {
      id: 'modes', title: 'Practice money and real money', sum: 'You begin with practice money. Real money is locked.', open: ['Agents', '/agents'], words: 'paper live mode sample data demo pretend real money locked',
      text: `
Pentad starts with practice money, called “paper”. The prices are real, the money is not. Real money stays locked until a long trial is over and you say so yourself.

## What the label at the top means
| **Paper mode** | practice money. An order goes to your practice account at Alpaca, the broker
| **Live** | real money. You won’t see this before the trial has ended and you have unlocked it
| **Mode unknown** | no answer came yet, so Pentad doesn’t guess

## Two more things you may see
| **Sample data** | made-up companies and figures, to show how the app looks. Nothing on that screen is real
| **Practice evening: nothing to approve** | real prices with a pretend account, before Alpaca is connected for orders. See [practice evenings](practice-evenings)

## When real money comes
First a [paper trial](paper-trial) of ${F.weeksMin} to ${F.weeksMax} weeks. Then a list of [conditions](before-real-money) that all have to be met. Then your own word. The app never makes that step by itself.
`,
    },
  ],
} satisfies Topic;
