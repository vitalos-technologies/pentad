import type { Topic } from '../articles.ts';
import { F, ON } from '../facts.ts';

export default {
  id: 'watch', title: 'Follow the market', sum: 'Stocks, news, dates, alerts and messages', icon: 'compass',
  articles: [
    {
      id: 'find-a-name', title: 'Find a stock or coin', sum: 'Discover has everything on the list.', about: ['05', '29'], open: ['Discover', '/discover'], words: 'discover search names ticker company sector filter movers gainers losers',
      text: `
[Discover](/discover) lists all ${F.names} stocks and coins. Search by name or ticker, choose **US**, **Global** or **Crypto**, or tap a sector. It opens with the largest moves, and **All stocks** below them has the whole list, coins included. Under **Sort and filter** you can look only at Buys, or only at what you hold.

The bookmark puts a stock or coin on your [watchlist](watchlist).

{/movers}## What moved most
{/movers}[Market movers](/movers) ranks the list by how much each rose or fell between two closes: **One day**, **One week** or **One month**. Shares and coins stand apart. What has happened since the last close is not in it.

A stock or coin that isn’t there is not on the list. Pentad doesn’t research it and can’t buy it. See [The list of stocks](the-list-of-names).
`,
    },
    {
      id: 'read-the-news', title: 'Read the news', sum: `The day’s news, and stories of the last ${F.newsDays} days about your stocks and coins.`, about: ['07'], open: ['Market news', '/news'], words: 'news stories headlines saved source used by outlets top newspaper subject markets economy companies technology crypto official offices regulators FDA SEC',
      text: `
[Market news](/news) opens with a big story and **Your stocks**: one story for each that you hold, watch or have a proposal for.

Then come Markets, Economy, Companies, Technology, Crypto and **Official news**. The row at the top opens one of them. A tap opens a story where it was published. The bookmark keeps it under **Saved**.

Pentad sorts stories by the words of their headlines. What is about something else, such as food or sport, is only in its outlet’s list, under **By outlet**.

## Official news
What offices such as the FDA, the SEC and the European Commission published in the last seven days, and new figures about the economy. A notice has the office’s own title; a figure has a line that Pentad fills in. Nobody chooses them, and no AI reads them. A tap opens the office’s page.

A title that may point at a person isn’t shown. A line by Pentad says which office it was, and the stock the notice names. **View all** also says how many notices aren’t here: minor, off topic, not in English, withdrawn, or worded for an AI.

“Page changed”: the time is of the page’s last change. It can be about something older.

## How new it is
When you open the page Pentad asks Alpaca for new headlines, at most every fifteen minutes, and the outlets, at most every ten. One that doesn’t answer isn’t on the page; [Sources](/intelligence/sources) lists them all.

During the evening run nobody is asked, and the page says from when its news is. What several tell stands once.

## What Pentad adds
Beside a stock stands how far it has moved today, when that is known. **Pentad’s reading** is of the stock, as on its page in [Intelligence](/intelligence), and never of the headline: nobody has judged that.
${ON.news ? '\nWhere it says that an agent used a story, that story was among the facts behind a verdict. A tap leads to that evening.\n' : '\nThe news is there for you to read. The agents don’t use it at the moment, so no verdict rests on it. See [Sentiment](sentiment).\n'}
`,
    },
    {
      id: 'dates-and-reminders', title: 'Dates and reminders', sum: 'What is coming this week, and a message before it.', about: ['08'], open: ['Calendar', '/calendar'], words: 'calendar earnings economy events reminder bell date',
      text: `
[Calendar](/calendar) shows the events of each day in UK time: figures about the economy${ON.earnings ? ', and when companies report' : '. Dates of company reports are missing for now, because Pentad has no source for them yet'}.

Tap the bell beside an event to be reminded. The message comes ${F.remindMinutes} minutes before, or at ${F.remindAt} UK when only the day is known. If the event moves, the message says so.

{/earnings}[Earnings calendar](/earnings) has the company reports alone, past and coming.
`,
    },
    {
      id: 'price-alerts', title: 'Price alerts', sum: 'A message when a price gets somewhere. It never trades.', about: ['11', '41'], open: ['Price alerts', '/alerts'], words: 'price alert target above below once daily always bell notify',
      text: `
1. In the menu, open **Price alerts**, tap **New alert** and type a stock, coin or ticker. Its **Advanced chart** has **Set price alert** too.
2. Choose **Rises above** or **Falls below**, and the price.
3. Choose how often: **Once**, **Daily** (once a day at most) or **Always** (every ${F.alwaysMinutes} minutes at most).
4. Tap **Create alert**.

Pentad looks every ${F.alertMinutes} minutes: at shares while New York is open, at coins day and night. It tells you when the price crosses your line, not when it is already beyond it.

! An alert only sends a message. It never places an order.

## All of them
You can have ${F.alertsMost} at a time.
{/alerts}[Alert centre](/alerts) lists them with how each stands. **Past its price** means that the price is beyond your line. It tells you again only after the price has been back and crosses once more.

If a share splits, its alert ends, because one share is then worth something else. You are told.
`,
    },
    {
      id: 'messages', title: 'Messages', sum: 'What Pentad tells you, and which messages can’t be turned off.', about: ['12'], open: ['Notifications', '/notifications'], words: 'notifications messages unread bell safety devices push',
      text: `
[Notifications](/notifications) keeps them all, those of today first. Tap one to open what it is about. **Mark all read** clears the dot on the bell.

## Three kinds
| Trades | proposals, orders that filled or ended, and everything about safety
| Research | the evening run, and changes to the list of stocks
| Alerts | your price alerts and reminders

## Safety comes always
Trading that stopped, a holding without a stop-loss, an account that doesn’t match, a new passkey: these come whatever you have turned off. A safety message repeats every ${F.safetyRepeatMinutes} minutes until you open Pentad.

## Your devices
At the end of the screen stand the phones and computers that get messages, ${F.devicesMost} at most. If you don’t know one, tap **Remove** and press [Stop all trading](stop-all-trading).
`,
    },
    {
      id: 'choose-your-messages', title: 'Choose your messages', sum: 'Quiet hours, and what may wait.', about: ['42'], at: '/notification-settings', open: ['Notification preferences', '/notification-settings'], words: 'quiet hours mute settings preferences night silence',
      text: `
On [Notification preferences](/notification-settings) you turn single kinds off. They then stand in the app only.

**Quiet hours** hold messages back at night. They come when the quiet hours end, unless you have read them by then. [Settings](/settings) shows the same hours for Intelligence, and there nothing comes later: what it tells at night stands in the app only, unless it is critical for something you hold. Until you choose, only Intelligence is quiet, from 22:30 to 07:00.

Under **Always sent** stand those that no setting holds back. If trading stops at three in the morning, you will hear of it.
`,
    },
    {
      id: 'what-happened', title: 'What happened', sum: 'Everything in one line of time.', about: ['21'], at: '/activity', open: ['Activity', '/activity'], words: 'activity log history events timeline new since',
      text: `
[Activity](/activity) lists what happened, newest first: orders, research, alerts, and events of the system such as a stop. Choose one kind at the top. A tap opens the thing itself.

Looking here marks nothing as read. Notifications has the messages you were sent; Activity has what took place.
`,
    },
    {
      id: 'search-everything', title: 'Search everything', sum: 'Stocks, orders, decisions and screens from one field.', about: ['22'], at: '/search', open: ['Search', '/search'], words: 'search find shortcuts pin menu',
      text: `
[Search](/search) finds stocks, coins, orders, the newest decisions and screens. What you type stays on this phone.

{/shortcuts}On [Manage shortcuts](/shortcuts) you choose the screens you use most. They then stand at the top of the menu.
`,
    },
    {
      id: 'saved-lists', title: 'Saved lists', sum: 'Lists of your own, for looking only.', about: ['28'], at: '/lists', open: ['Saved watchlists', '/lists'], words: 'saved watchlists own lists groups',
      text: `
On [Saved watchlists](/lists) you put stocks and coins together as you like and give the list a name.

A list changes nothing: not what is researched, not what may be bought, not what you hold, and not your [watchlist](watchlist).
`,
    },
    {
      id: 'company-reports', title: 'Company reports', sum: 'When companies report, and what they reported before.', about: ['36'], at: '/earnings', open: ['Earnings calendar', '/earnings'], words: 'earnings reports results estimates date',
      text: `
[Earnings calendar](/earnings) shows coming and past reports. When the hour isn’t confirmed only the day stands there. A missing estimate is shown as missing, never as nought.

Prices often jump on such a day. A [stop-loss](the-stop-loss) can then sell well below its price.
`,
    },
  ],
} satisfies Topic;
