import { lastMode } from '../api.ts';
import { onEnter } from '../components/action.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { Heading, LinkRow } from '../components/parts.tsx';
import { BackHeader, Frame } from '../components/shell.tsx';
import { useTimer } from '../now.ts';
import { useKept, isText } from '../router.tsx';

interface Group { name: string; entries: readonly (readonly [term: string, meaning: string])[]; link: { to: string; icon: IconName; label: string } }

/** What the words on the other screens mean. A word of theirs that changes, changes here: help.test.tsx holds the states of an order and the calls to it. */
export const GROUPS: readonly Group[] = [
  { name: 'Signals and calls', link: { to: '/runs/latest', icon: 'agents', label: 'Daily run' }, entries: [
    ['F, S and T', 'The three checks on a name. Fundamentals looks at the company\'s own figures, Sentiment at the news, Technicals at the price\'s trend.'],
    ['+ = \u2212', 'What a check found: good (+), bad (\u2212) or in between (=). In between also stands where there was nothing to judge. A dot means no verdict yet.'],
    ['Buy, Hold, Sell', 'The portfolio manager\'s view of a name. On a name you do not hold, Sell means "would not hold" and makes no order.'],
    ['Proposal', 'A trade Pentad suggests. Nothing is sent until you approve it.'],
    ['Risk gate', 'Fixed rules in code, not AI. It checks every proposal against your limits when it is made, and again when you approve it. What breaks a limit is Blocked.'],
  ] },
  { name: 'Paper and live', link: { to: '/agents', icon: 'shield-check', label: 'Your limits, on Agents' }, entries: [
    ['Paper mode', 'Practice money in a paper account at Alpaca. The prices are real, the money is not. A real order can fill at another price than a paper one.'],
    ['Live', 'Real money. It stays locked until the paper trial has been passed and you have said yes to it.'],
    ['Practice evening', 'An evening before a broker is connected. Pentad researches as usual and writes down what it would have proposed, and no order can leave.'],
    ['Sample data', 'Made-up figures that show what a screen looks like. The label stands on every screen that has them.'],
  ] },
  { name: 'The states of an order', link: { to: '/orders', icon: 'clock', label: 'Order history' }, entries: [
    ['Checking', 'It was sent, and Alpaca has not said yet what became of it. Pentad goes on asking.'],
    ['Queued', 'Alpaca has it. It waits for the market to open, or for its price.'],
    ['Partly filled', 'A part was bought or sold. The rest is still open.'],
    ['Filled', 'All of it was bought or sold.'],
    ['Cancelling', 'You cancelled it, and Alpaca has not confirmed that. Until then it can still fill.'],
    ['Cancelled', 'It was ended before it was filled.'],
    ['Expired', 'Its time ran out before its price came. For shares that is the close of the day.'],
    ['Rejected', 'Alpaca did not take it. The order\'s own screen says why, if Alpaca said so.'],
    ['Rest cancelled, rest expired', 'A part was filled before it ended. That part counts, the rest does not.'],
  ] },
  { name: 'Why a price can be old', link: { to: '/watchlist', icon: 'star', label: 'Watchlist' }, entries: [
    ['The market is closed', 'New York trades shares from 14:30 to 21:00 UK on most working days. Outside that the last price stays, and says from when it is. Coins trade day and night.'],
    ['A day\'s close', '"28 Dec close" is the last price of that day. The evening run stores it, and it stands where there is no newer one.'],
    ['No newer prices for now', 'Pentad\'s screens may ask Alpaca only so often in a day. When that is used up, they say so and keep the prices they have until the next day.'],
    ['No price', 'None is stored yet, as for a name that has just been added. The next evening run fetches it.'],
    ['Offline', 'Without a connection a screen shows what it saved last, and when that was. After a day it is deleted.'],
  ] },
  { name: 'Install Pentad', link: { to: '/agents', icon: 'smartphone', label: 'This phone, on Agents' }, entries: [
    ['On an iPhone', 'Open Pentad in Safari, tap Share, then Add to Home Screen. Notifications work only once it is installed.'],
    ['On Android', 'Open Pentad in Chrome, open the browser menu, then tap Install app.'],
  ] },
];

/** The groups with the entries that hold every word typed, in the term, its meaning or the group's name. */
export function find(typed: string): Group[] {
  const asked = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return GROUPS.map(g => ({ ...g, entries: g.entries.filter(e => { const text = `${g.name} ${e.join(' ')}`.toLowerCase(); return asked.every(a => text.includes(a)); }) })).filter(g => g.entries.length > 0);
}

/** It asks for nothing, so it is there without a connection and when Pentad does not answer (APP-250). */
export function Help() {
  const [q, search] = useKept('q', '', isText);
  const mode = useTimer().now?.mode ?? lastMode() ?? 'unknown', found = find(q);
  return (
    <Frame screen="help" tab="today">
      <BackHeader label="Menu" to="/menu" mode={mode} />
      <div className="title"><h1>Help and glossary</h1></div>
      <div className="field"><Icon name="search" size={22} /><input type="search" value={q} onChange={e => search(e.target.value)} onKeyDown={onEnter()} enterKeyHint="search" placeholder="Search help" aria-label="Search help" autoComplete="off" maxLength={40} /></div>
      {found.length === 0 && <p className="plain" role="status">Nothing here has that word.</p>}
      <div className="glossary">
        {found.map(g => (
          <section key={g.name}>
            <Heading>{g.name}</Heading>
            <dl className="card terms">{g.entries.map(([term, meaning]) => <div key={term}><dt>{term}</dt><dd>{meaning}</dd></div>)}</dl>
            <LinkRow to={g.link.to} icon={g.link.icon} label={g.link.label} />
          </section>
        ))}
      </div>
    </Frame>
  );
}
