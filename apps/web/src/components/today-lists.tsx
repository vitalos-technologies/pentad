// The two lists beside the watchlist on Today (APP-306, APP-307). Each asks for its answer only when its tab is opened.
import type { ReactNode } from 'react';
import type { Discover, DiscoverName, Portfolio } from '@pentad/shared/schemas';
import { signedPct } from '@pentad/core/format';
import { useApi, type Loaded } from '../api.ts';
import { oneOf, useKept, Link } from '../router.tsx';
import { namePath } from '../routes.ts';
import { DayLine, LineTime } from './day-line.tsx';
import { Holdings } from './holdings.tsx';
import { commonTime, FiguresOf, ListTime, NowPrice, PriceTime } from './last-price.tsx';
import { Chips, Credit, LinkRow, Logo, tone } from './parts.tsx';
import { Failed, SavedAt, Skeleton } from './screen.tsx';
import { Short } from './short.tsx';

/** One part of a screen that reads an answer of its own, and says itself when that is a saved one: the screen above it may have a new answer all the same. */
function Part<T>({ of: loaded, retry, children }: { of: Loaded<T>; retry: () => void; children: (data: T) => ReactNode }) {
  if (loaded.state === 'ready') return <><SavedAt of={loaded} />{children(loaded.data)}</>;
  if (loaded.state === 'loading') return <Skeleton blocks={[[32, 12], [280, 12, 'wide']]} />;
  if (loaded.state === 'no-data') return <p className="plain" role="status">There is no real data here yet.</p>;
  return loaded.state === 'signed-out' ? null : <Failed retry={retry} what="This list" {...(loaded.state === 'offline' && { text: 'Offline. Nothing saved in the last day.' })} />;
}

const GROUPS = { All: null, US: 'us', Global: 'global', Crypto: 'crypto' } as const satisfies Record<string, DiscoverName['group'] | null>;
type Group = keyof typeof GROUPS;
const KEYS = Object.keys(GROUPS) as Group[];

/** "150 stocks and coins", "100 stocks", "1 coin". */
const counted = (n: number, of: Group): string => (of === 'All' ? `${n} stocks and coins` : `${n} ${of === 'Crypto' ? 'coin' : 'stock'}${n === 1 ? '' : 's'}`);

/** "All stocks", as the Owner calls it, coins included: everything Pentad looks at, whole, in the order of its own list: the largest first. Search and filters are on Discover. */
export const AllStocks = () => {
  const [loaded, retry] = useApi<Discover>('/api/discover?period=today', { prices: d => d.names.map(n => n.symbol), live: d => d.names.map(n => n.symbol) });
  const [group, show] = useKept<Group>('group', 'All', oneOf(KEYS));
  return (
    <Part of={loaded} retry={retry}>
      {data => {
        const names = data.names.filter(n => GROUPS[group] === null || n.group === GROUPS[group]), time = commonTime(names, data.as_of);
        return (
          <>
            <Chips label="Group" chips={KEYS} value={group} onChange={show} />
            <p className="listhead"><span>{counted(names.length, group)}</span><ListTime of={time} /></p>
            <LineTime of={names} asOf={data.as_of} />
            {names.length > 0 && (
              <div className="card list wide long">
                {names.map(n => (
                  <Link key={n.symbol} className="row nm" to={namePath(n)}>
                    <Logo symbol={n.symbol} mark={n.logo} size={33} />
                    <div className="row-main"><div className="tk">{n.symbol}</div><div className="sub">{n.sub}</div></div>
                    <DayLine of={n} />
                    <div className="row-num"><div className="num"><NowPrice symbol={n.symbol} value={n.price} /></div><div className={`chg ${tone(n.change_bps)}`}>{signedPct(BigInt(n.change_bps), 1)}</div><PriceTime row={n} list={time} asOf={data.as_of} /></div>
                  </Link>
                ))}
              </div>
            )}
            <LinkRow to="/discover" icon="search" label="Search and filter" look="wide" />
            <Credit of={data.credit} />
          </>
        );
      }}
    </Part>
  );
};

/** What is held, under the balance that it makes up. The rest of Portfolio is one tap on. */
export const Held = () => {
  const [loaded, retry] = useApi<Portfolio>('/api/portfolio');
  return (
    <Part of={loaded} retry={retry}>
      {data => <>{data.valued_at === null ? <Short line="Not known yet" more={<p>What you hold shows here once Alpaca is connected and has answered.</p>} /> : <><FiguresOf at={data.valued_at} asOf={data.as_of} /><div className="tablist"><Holdings of={data} /></div></>}<LinkRow to="/portfolio" icon="wallet" label="Full portfolio" look="wide" /></>}
    </Part>
  );
};
