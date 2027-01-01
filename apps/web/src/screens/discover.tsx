import { useEffect, useState } from 'react';
import type { Discover as Data, DiscoverName, Period } from '@pentad/shared/schemas';
import { price, signedPct } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { Reason, onEnter } from '../components/action.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { DayLine, LineTime } from '../components/day-line.tsx';
import { commonTime, ListTime, PriceTime } from '../components/last-price.tsx';
import { Chips, Credit, Cta, Heading, LinkRow, Logo, Pick, Spark, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { isLive, together, useLines } from '../lines.ts';
import { useTimer } from '../now.ts';
import { go, Link, useKept, isSet, isText, oneOf } from '../router.tsx';
import { namePath } from '../routes.ts';

const GROUPS = { All: null, US: 'us', Global: 'global', Crypto: 'crypto' } as const;
const PERIODS = { today: 'Today', week: 'Week', month: 'Month' } as const;
const CALLS = { 'Any call': null, Buy: 'buy', Hold: 'hold', Sell: 'sell' } as const;
const SORTS = { 'Largest move': 'move', 'A to Z': 'name' } as const;
/** The mockup's two sectors have their own marks; any other gets the plain one. */
const SECTORS: Record<string, readonly [IconName, string]> = { Cloud: ['server', 'c-purple'], Energy: ['zap', 'c-amber'] };
const NO_LINE = { points: [] };
const keys = <K extends string>(o: Record<K, unknown>): K[] => Object.keys(o) as K[];

const many = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "100 stocks", "20 coins", or "150 stocks and coins". */
const countOf = (names: readonly DiscoverName[]): string => { const coins = names.filter(n => n.group === 'crypto').length; return coins === 0 ? many(names.length, 'stock') : coins === names.length ? many(coins, 'coin') : `${names.length} stocks and coins`; };

/** Swap on Watchlist opens this screen with the name to replace. */
const swapping = (): string | null => new URLSearchParams(window.location.search).get('swap');

const Row = ({ n, time, data, offline, onPin, busy }: { n: DiscoverName; time: ReturnType<typeof commonTime>; data: Data; offline: boolean; onPin: (symbols: string[]) => void; busy: boolean }) => {
  const [mine, setMine] = useState(false);
  const swap = swapping();
  const pins = data.names.filter(x => x.pinned).map(x => x.symbol);
  const choose = (): void => {
    setMine(true);
    if (swap && !n.pinned) go(`/watchlist?swap=${encodeURIComponent(swap)}&add=${encodeURIComponent(n.symbol)}`);
    else if (n.pinned) onPin(pins.filter(s => s !== n.symbol));
    else if (pins.length < data.slots) onPin([...pins, n.symbol]);
    else go(`/watchlist?add=${encodeURIComponent(n.symbol)}`); // every slot is in use: choose there which one it takes
  };
  return (
    <li className="row mover">
      <Link className="mover-main" to={namePath(n)}>
        <Logo symbol={n.symbol} mark={n.logo} size={33} />
        <div className="row-main"><div className="tk">{n.symbol}</div><div className="sub">{n.sub}</div></div>
        {data.period === 'today' ? <DayLine of={n} /> : <Spark prices={n.trend} up={n.change_bps >= 0} />}
        <div className="row-num"><div className="num">{price(n.price)}</div><div className={`chg ${tone(n.change_bps)}`}>{signedPct(BigInt(n.change_bps), 1)}</div><PriceTime row={n} list={time} asOf={data.as_of} /></div>
      </Link>
      <button type="button" className={`hit ${n.pinned ? 'c-lime' : ''}`} aria-pressed={n.pinned} aria-label={`${n.symbol} in your watchlist`} disabled={busy || offline} aria-busy={(busy && mine) || undefined} onClick={choose}><Icon name="bookmark" size={22} filled={n.pinned} /></button>
    </li>
  );
};

interface Order { key: string; names: ReadonlyMap<string, number>; movers: readonly string[]; sectors: readonly string[] }
const orderOf = (key: string, { names, movers, sectors }: Data): Order => ({ key, movers, sectors: sectors.map(s => s.name), names: new Map([...names].sort((a, b) => Math.abs(b.change_bps) - Math.abs(a.change_bps)).map((n, k) => [n.symbol, k])) });
/** The order is of the newest moves when you enter, come back or choose. In between it is held, so that no row goes from under a finger while the prices move (APP-019). */
function useOrder(data: Data, choice: string): Order {
  const { as_of: asOf } = data, [back, comeBack] = useState({ times: 0, from: '' });
  useEffect(() => {
    const seen = (): void => { if (document.visibilityState === 'visible') comeBack(b => ({ times: b.times + 1, from: asOf })); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [asOf]);
  // On the way back the answer of before is still there. The next one brings the new order.
  const key = [choice, data.period, back.from === asOf ? back.times - 1 : back.times, ...data.names.map(n => n.symbol)].join(), [held, hold] = useState(() => orderOf(key, data));
  if (held.key === key) return held;
  const next = orderOf(key, data);
  hold(next);
  return next;
}

const Ready = ({ data, offline, period, onPeriod }: { data: Data; offline: boolean; period: Period; onPeriod: (p: Period) => void }) => {
  const [q, search] = useKept('q', '', isText);
  const [group, showGroup] = useKept<keyof typeof GROUPS>('group', 'All', oneOf(keys(GROUPS)));
  const [more, showMore] = useKept('more', false, isSet);
  const [sector, showSector] = useKept<string | null>('sector', null, v => v === null || isText(v));
  const [call, showCall] = useKept<keyof typeof CALLS>('call', 'Any call', oneOf(keys(CALLS)));
  const [held, showHeld] = useKept<'Held or not' | 'Held'>('held', 'Held or not', oneOf(['Held or not', 'Held']));
  const [sort, showSort] = useKept<keyof typeof SORTS>('sort', 'Largest move', oneOf(keys(SORTS)));
  const [whole, showWhole] = useKept('whole', false, isSet);
  const { change, busy, problem } = useChange(refresh), lines = useLines(), { works } = useTimer();
  const words = q.trim().toLowerCase();
  const narrowed = Boolean(words) || GROUPS[group] !== null || sector !== null || CALLS[call] !== null || held === 'Held' || SORTS[sort] === 'name';
  const order = useOrder(data, JSON.stringify([words, group, sector, call, held, sort, whole]));
  const names = narrowed || whole
    ? data.names.filter(n => (!GROUPS[group] || n.group === GROUPS[group]) && (!words || n.symbol.toLowerCase().includes(words) || n.name.toLowerCase().includes(words)) && (!sector || n.sector === sector) && (!CALLS[call] || n.call === CALLS[call]) && (held !== 'Held' || n.held))
      .sort(SORTS[sort] === 'name' ? (a, b) => a.symbol.localeCompare(b.symbol) : (a, b) => order.names.get(a.symbol)! - order.names.get(b.symbol)!)
    : order.movers.flatMap(s => data.names.find(n => n.symbol === s) ?? []);
  const used = data.names.filter(n => n.pinned).length;
  const swap = swapping(), time = commonTime(names, data.as_of);
  /** The moves of another period never stand under the one that was chosen. */
  const own = data.period === period;
  const allRow = names.length < data.names.length || whole ? <li key="whole" className="row"><button type="button" className="all-row" aria-expanded={whole} onClick={() => showWhole(!whole)}>{whole ? 'Market movers only' : 'All stocks'}<Icon name="chevron-down" weight={2.4} /></button></li> : null;
  return (
    <>
      {swap && <p className="notice" role="status"><span>{`Which name takes ${swap}'s place?`}</span><Link className="btn outline" to="/watchlist">Cancel</Link></p>}
      <div className="field">
        <Icon name="search" size={22} /><input type="search" value={q} onChange={e => search(e.target.value)} onKeyDown={onEnter()} enterKeyHint="search" placeholder="Search names or tickers" aria-label="Search names or tickers" autoComplete="off" />
        <button type="button" aria-expanded={more} aria-label="Sort and filter" onClick={() => showMore(!more)}><Icon name="settings-2" size={22} /></button>
      </div>
      {more && (
        <div className="filters">
          <Chips label="Sort" chips={keys(SORTS)} value={sort} onChange={showSort} /><Chips label="Call" chips={keys(CALLS)} value={call} onChange={showCall} /><Chips label="Held" chips={['Held or not', 'Held']} value={held} onChange={showHeld} />
          <Chips label="Sector" chips={['Any sector', ...new Set(data.names.flatMap(n => n.sector ?? []))]} value={sector ?? 'Any sector'} onChange={s => showSector(s === 'Any sector' ? null : s)} />
        </div>
      )}
      <Chips label="Group" chips={keys(GROUPS)} value={group} onChange={showGroup} />
      {!own && data.sectors.length > 0 && <Skeleton blocks={[[77, 15]]} />}
      {own && data.sectors.length > 0 && (
        <div className="sectors">
          {order.sectors.flatMap(name => data.sectors.find(s => s.name === name) ?? []).map(s => {
            const [icon, colour] = SECTORS[s.name] ?? (['chart-no-axes-column', 'c-cyan'] as const), own = data.names.filter(n => n.sector === s.name && n.group !== 'crypto');
            return <button key={s.name} type="button" className="card sector" aria-pressed={sector === s.name} aria-label={`${s.name}, ${signedPct(BigInt(s.change_bps), 1)}`} onClick={() => showSector(sector === s.name ? null : s.name)}><span className={colour}><Icon name={icon} size={34} weight={1.7} /></span><span><b className={s.name.length > 12 ? 'long-name' : undefined}>{s.name}</b><Spark {...(period === 'today' ? { line: together(lines, own) ?? NO_LINE, live: works && own.some(n => isLive(n)) } : { prices: s.trend })} up={s.change_bps >= 0} width={104} height={26} /></span></button>;
          })}
        </div>
      )}
      <Heading beside={own && names.length > 0 && <ListTime of={time} />} right={<Pick label="Period" options={PERIODS} value={period} onChange={onPeriod} look="muted" />}>{narrowed || whole ? countOf(names) : 'Market movers'}</Heading>
      {own && period === 'today' && <LineTime of={names} asOf={data.as_of} />}
      {!own ? <Skeleton blocks={[[280, 0, 'wide']]} /> : names.length === 0 ? <Short line="No major name matches." more={<p>{data.ranked_by === 'market_value' ? 'Pentad covers the 150 largest it can trade.' : 'Pentad covers 150 large names, chosen by how much is traded in them.'}</p>} />
        : <ul className="card list wide">{whole && !narrowed && allRow}{names.map(n => <Row key={n.symbol} n={n} time={time} data={data} offline={offline} busy={busy} onPin={symbols => void change('/api/watchlist', { method: 'PUT', body: { symbols } })} />)}{!whole && !narrowed && allRow}</ul>}
      <Reason offline={offline} problem={problem} />
      <Credit of={data.credit} />
      <Cta icon="star" to="/watchlist" title="Research watchlist" sub={`${used} of ${data.slots} slots in use`} />
      <LinkRow to="/movers" icon="trending-up" label="What rose and fell most" />
    </>
  );
};

/** What the buttons are about. The prices, and the order that follows from them, go on by themselves. */
const aboutOf = ({ names, sectors, ...d }: Data): unknown => ({ ...d, as_of: null, movers: null, no_newer_prices: null, sectors: sectors.map(s => s.name).sort(), names: names.map(n => [n.symbol, n.name, n.group, n.sector, n.call, n.held, n.pinned]) });
export const Discover = () => {
  const [period, showPeriod] = useKept<Period>('period', 'today', oneOf(keys(PERIODS)));
  return (
    <Screen<Data> id="05-discover" about={aboutOf} prices={d => d.names.map(n => n.symbol)} path={`/api/discover?period=${period}`} back={{ label: 'Today', to: '/' }} title={{ text: 'Discover', look: 'big' }} loading={<Skeleton blocks={[[44, 19], [32, 17], [77, 15], [25, 21], [329, 15, 'wide'], [73, 24], [44, 12]]} />}>
      {(data, offline) => <Ready data={data} offline={offline} period={period} onPeriod={showPeriod} />}
    </Screen>
  );
};
