import type { Movers as Data } from '@pentad/shared/schemas';
import { price, signedPct, ukDay } from '@pentad/core/format';
import { Chips, Credit, Heading, Logo, tone } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Short } from '../components/short.tsx';
import { isSet, Link, oneOf, useKept } from '../router.tsx';
import { namePath } from '../routes.ts';

type Part = NonNullable<Data['shares']>;
type Period = Data['period'];
const PERIODS = { 'One day': 'today', 'One week': 'week', 'One month': 'month' } as const satisfies Record<string, Period>;
const KINDS = { Shares: 'shares', Coins: 'coins' } as const;
const keys = <K extends string>(of: Record<K, unknown>): K[] => Object.keys(of) as K[];
/** So many of each before "Show all". */
const FIRST = 10;

const Row = ({ n }: { n: Part['names'][number] }) => (
  <li>
    <Link className="row" to={namePath(n)}>
      <Logo symbol={n.symbol} mark={n.logo} size={33} />
      <div className="row-main"><div className="tk">{n.symbol}</div><div className="sub">{[n.sub, n.held && 'held', n.pinned && 'pinned'].filter(Boolean).join(' · ')}</div></div>
      <div className="row-num"><div className="num">{price(n.price)}</div><div className={`chg ${tone(n.change_bps)}`}>{signedPct(BigInt(n.change_bps), 1)}</div></div>
    </Link>
  </li>
);

const Side = ({ title, names, all }: { title: string; names: Part['names']; all: boolean }) => (
  <>
    <Heading right={names.length > 0 && <span className="muted">{all || names.length <= FIRST ? names.length : `${FIRST} of ${names.length}`}</span>}>{title}</Heading>
    {names.length === 0 ? <p className="plain">None.</p> : <ul className="card list wide">{(all ? names : names.slice(0, FIRST)).map(n => <Row key={n.symbol} n={n} />)}</ul>}
  </>
);

const Ranking = ({ part, asOf, coins }: { part: Data['shares']; asOf: string; coins: boolean }) => {
  const [all, showAll] = useKept('all', false, isSet);
  if (!part) return <p className="plain">No two closes to compare yet.</p>;
  const day = (d: string): string => ukDay(`${d}T12:00:00Z`, asOf);
  const up = part.names.filter(n => n.change_bps > 0), down = part.names.filter(n => n.change_bps < 0).reverse(), still = part.names.length - up.length - down.length;
  return (
    <>
      <Short line={`${day(part.to)} against ${day(part.from)}`} more={<p>{coins ? 'This compares the prices at the end of these two days, at midnight UTC.' : 'This compares the last prices of these two days, when New York closed.'} What has happened since isn’t in it.</p>} />
      <Side title="Rose most" names={up} all={all} />
      <Side title="Fell most" names={down} all={all} />
      {still > 0 && <p className="plain">{`${still} did not move.`}</p>}
      {part.left_out > 0 && <p className="plain c-amber">{`${part.left_out} not ranked: a close is missing.`}</p>}
      {Math.max(up.length, down.length) > FIRST && <button type="button" className="btn outline block" aria-pressed={all} onClick={() => showAll(!all)}>{all ? 'Show fewer' : 'Show all'}</button>}
    </>
  );
};

/** Screen 29 (APP-229). Closes only, and it says which. */
export const MarketMovers = () => {
  const [period, showPeriod] = useKept<keyof typeof PERIODS>('period', 'One day', oneOf(keys(PERIODS)));
  const [kind, showKind] = useKept<keyof typeof KINDS>('kind', 'Shares', oneOf(keys(KINDS)));
  return (
    <Screen<Data> id="29-market-movers" path={`/api/movers?period=${PERIODS[period]}`} back={{ label: 'Discover', to: '/discover' }} title={{ text: 'Market movers' }} loading={<Skeleton blocks={[[32, 14], [32, 12], [34, 12], [22, 20], [169, 9, 'wide'], [22, 20], [169, 9, 'wide']]} />}>
      {data => (
        <>
          <Chips label="Period" chips={keys(PERIODS)} value={period} onChange={showPeriod} />
          <Chips label="Kind" chips={keys(KINDS)} value={kind} onChange={showKind} />
          {/* The moves of another period never stand under the one that was chosen. */}
          {data.period === PERIODS[period] ? <Ranking part={data[KINDS[kind]]} asOf={data.as_of} coins={kind === 'Coins'} /> : <Skeleton blocks={[[34, 12], [22, 20], [280, 9, 'wide']]} />}
          {kind === 'Coins' && <Credit of={data.credit} />}
        </>
      )}
    </Screen>
  );
};
