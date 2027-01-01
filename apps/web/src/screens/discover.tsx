import { useState } from 'react';
import type { Discover as Data, DiscoverName, Period } from '@pentad/shared/schemas';
import { price, signedPct } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { Reason, onEnter } from '../components/action.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { commonTime, ListTime, PriceTime } from '../components/last-price.tsx';
import { Chips, Credit, Cta, Heading, LinkRow, Logo, Pick, Spark, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { go, Link, useKept, isSet, isText, oneOf } from '../router.tsx';
import { namePath } from '../routes.ts';

const GROUPS = { All: null, 'US stocks': 'us', Crypto: 'crypto' } as const;
const PERIODS = { today: 'Today', week: 'Week', month: 'Month' } as const;
const CALLS = { 'Any call': null, Buy: 'buy', Hold: 'hold', Sell: 'sell' } as const;
const SORTS = { 'Largest move': 'move', 'A to Z': 'name' } as const;
/** The mockup's two sectors have their own marks; any other gets the plain one. */
const SECTORS: Record<string, readonly [IconName, string]> = { Cloud: ['server', 'c-purple'], Energy: ['zap', 'c-amber'] };
const keys = <K extends string>(o: Record<K, unknown>): K[] => Object.keys(o) as K[];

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
        <Spark prices={n.trend} up={n.change_bps >= 0} />
        <div className="row-num"><div className="num">{price(n.price)}</div><div className={`chg ${tone(n.change_bps)}`}>{signedPct(BigInt(n.change_bps), 1)}</div><PriceTime row={{ priced_on: n.priced_on }} list={time} asOf={data.as_of} /></div>
      </Link>
      <button type="button" className={`hit ${n.pinned ? 'c-lime' : ''}`} aria-pressed={n.pinned} aria-label={`${n.symbol} in your watchlist`} disabled={busy || offline} aria-busy={(busy && mine) || undefined} onClick={choose}><Icon name="bookmark" size={22} filled={n.pinned} /></button>
    </li>
  );
};

const Ready = ({ data, offline, period, onPeriod }: { data: Data; offline: boolean; period: Period; onPeriod: (p: Period) => void }) => {
  const [q, search] = useKept('q', '', isText);
  const [group, showGroup] = useKept<keyof typeof GROUPS>('group', 'All', oneOf(keys(GROUPS)));
  const [more, showMore] = useKept('more', false, isSet);
  const [sector, showSector] = useKept<string | null>('sector', null, v => v === null || isText(v));
  const [call, showCall] = useKept<keyof typeof CALLS>('call', 'Any call', oneOf(keys(CALLS)));
  const [held, showHeld] = useKept<'Held or not' | 'Held'>('held', 'Held or not', oneOf(['Held or not', 'Held']));
  const [sort, showSort] = useKept<keyof typeof SORTS>('sort', 'Largest move', oneOf(keys(SORTS)));
  const { change, busy, problem } = useChange(refresh);
  const words = q.trim().toLowerCase();
  const narrowed = Boolean(words) || sector !== null || CALLS[call] !== null || held === 'Held' || SORTS[sort] === 'name';
  const inGroup = (n: DiscoverName): boolean => !GROUPS[group] || n.group === GROUPS[group];
  const names = narrowed
    ? data.names.filter(n => inGroup(n) && (!words || n.symbol.toLowerCase().includes(words) || n.name.toLowerCase().includes(words)) && (!sector || n.sector === sector) && (!CALLS[call] || n.call === CALLS[call]) && (held !== 'Held' || n.held))
      .sort(SORTS[sort] === 'name' ? (a, b) => a.symbol.localeCompare(b.symbol) : (a, b) => Math.abs(b.change_bps) - Math.abs(a.change_bps))
    : data.movers.flatMap(s => data.names.find(n => n.symbol === s) ?? []).filter(inGroup);
  const used = data.names.filter(n => n.pinned).length;
  const swap = swapping(), time = commonTime(names.map(n => ({ priced_on: n.priced_on })), data.as_of);
  /** The moves of another period never stand under the one that was chosen. */
  const own = data.period === period;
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
          {data.sectors.map(s => {
            const [icon, colour] = SECTORS[s.name] ?? (['chart-no-axes-column', 'c-cyan'] as const);
            return <button key={s.name} type="button" className="card sector" aria-pressed={sector === s.name} aria-label={`${s.name}, ${signedPct(BigInt(s.change_bps), 1)}`} onClick={() => showSector(sector === s.name ? null : s.name)}><span className={colour}><Icon name={icon} size={34} weight={1.7} /></span><span><b>{s.name}</b><Spark prices={s.trend} up={s.change_bps >= 0} width={104} height={26} /></span></button>;
          })}
        </div>
      )}
      <Heading beside={own && names.length > 0 && <ListTime of={time} />} right={<Pick label="Period" options={PERIODS} value={period} onChange={onPeriod} look="muted" />}>{narrowed ? 'Names' : 'Market movers'}</Heading>
      {!own ? <Skeleton blocks={[[280, 0, 'wide']]} /> : names.length === 0 ? <Short line="No major name matches." more={<p>{data.ranked_by === 'market_value' ? 'Pentad covers the 150 largest it can trade.' : 'Pentad covers 150 large names, chosen by how much is traded in them.'}</p>} />
        : <ul className="card list wide">{names.map(n => <Row key={n.symbol} n={n} time={time} data={data} offline={offline} busy={busy} onPin={symbols => void change('/api/watchlist', { method: 'PUT', body: { symbols } })} />)}</ul>}
      <Reason offline={offline} problem={problem} />
      <Credit of={data.credit} />
      <Cta icon="star" to="/watchlist" title="Research watchlist" sub={`${used} of ${data.slots} slots in use`} />
      <LinkRow to="/movers" icon="trending-up" label="What rose and fell most" />
    </>
  );
};

export const Discover = () => {
  const [period, showPeriod] = useKept<Period>('period', 'today', oneOf(keys(PERIODS)));
  return (
    <Screen<Data> id="05-discover" about={d => ({ ...d, as_of: null })} path={`/api/discover?period=${period}`} back={{ label: 'Today', to: '/' }} title={{ text: 'Discover', look: 'big' }} loading={<Skeleton blocks={[[44, 19], [32, 17], [77, 15], [25, 21], [280, 15, 'wide'], [73, 24], [44, 12]]} />}>
      {(data, offline) => <Ready data={data} offline={offline} period={period} onPeriod={showPeriod} />}
    </Screen>
  );
};
