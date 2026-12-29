import { useState } from 'react';
import type { Order, Orders as Data } from '@pentad/shared/schemas';
import { money, ukDay } from '@pentad/core/format';
import { Icon } from '../components/icon.tsx';
import { Chevron, Chips, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link } from '../router.tsx';
import { positionPath } from '../routes.ts';
import { ORDER_STATES, TYPES, what } from '../words.ts';

const STATES = { All: null, Pending: ['checking', 'queued', 'partly_filled'], Filled: ['filled'], Cancelled: ['cancelled', 'expired', 'rejected'] } as const satisfies Record<string, readonly Order['status'][] | null>;
type State = keyof typeof STATES;
const SIDES = { 'Buys and sells': null, Buys: 'buy', Sells: 'sell' } as const;
const DATES = { 'Any date': null, '7 days': 7, '30 days': 30 } as const;

/** A filled buy of a name still held opens its position; every other order opens its own status (design/navigation.md). */
const open = (o: Order): string => (o.status === 'filled' && o.side === 'buy' && o.held ? positionPath(o.symbol) : `/orders/${o.id}`);

const Row = ({ o }: { o: Order }) => {
  const [label, look] = ORDER_STATES[o.status];
  return (
    <Link className="row ord" to={open(o)}>
      <Logo symbol={o.symbol} mark={o.logo} size={33} />
      <div className="row-main"><div className="tk">{what(o)}</div><div className="sub">{`${o.qty} ${o.unit} · ${o.outside ? 'Outside Pentad' : TYPES[o.order_type]}`}</div></div>
      <div className="row-num"><div className="num">{o.amount_cents === null ? '—' : money(BigInt(o.amount_cents))}</div><div className={`st ${look}`}>{label}</div></div><Chevron />
    </Link>
  );
};

const Ready = ({ data }: { data: Data }) => {
  const [q, search] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '');
  const [state, showState] = useState<State>('All');
  const [more, showMore] = useState(false);
  const [side, showSide] = useState<keyof typeof SIDES>('Buys and sells');
  const [dates, showDates] = useState<keyof typeof DATES>('Any date');
  const since = DATES[dates] === null ? 0 : Date.parse(data.as_of) - DATES[dates] * 86_400_000;
  const days = new Map<string, Order[]>();
  for (const o of data.orders) {
    const states: readonly Order['status'][] | null = STATES[state];
    if ((states && !states.includes(o.status)) || (SIDES[side] && o.side !== SIDES[side]) || !o.symbol.includes(q.trim().toUpperCase()) || Date.parse(o.created_at) < since) continue;
    const day = ukDay(o.created_at, data.as_of);
    days.set(day, [...(days.get(day) ?? []), o]);
  }
  return (
    <>
      <div className="field slim">
        <Icon name="search" size={22} /><input type="search" value={q} onChange={e => search(e.target.value)} placeholder="Search by ticker" aria-label="Search by ticker" autoComplete="off" autoCapitalize="characters" /><i className="vr" />
        <button type="button" aria-expanded={more} aria-label="Date and side" onClick={() => showMore(!more)}><Icon name="settings-2" size={22} /></button>
      </div>
      {more && <><Chips label="Side" chips={Object.keys(SIDES) as (keyof typeof SIDES)[]} value={side} onChange={showSide} /><Chips label="Dates" chips={Object.keys(DATES) as (keyof typeof DATES)[]} value={dates} onChange={showDates} /></>}
      <Chips label="State" chips={Object.keys(STATES) as State[]} value={state} onChange={showState} />
      {days.size === 0 && <p className="plain">{data.orders.length === 0 ? 'No orders yet.' : 'No order matches.'}</p>}
      {[...days].map(([day, orders]) => <section key={day} className="card ordgroup wide"><h2 className="ord-date">{day}</h2>{orders.map(o => <Row key={o.id} o={o} />)}</section>)}
      {data.orders.length > 0 && <a className="card linkrow wide" href="/api/orders/export.csv" download><span className="lr-ic"><Icon name="download" size={24} /></span><b>Export activity</b><span className="lr-right">CSV</span><Chevron /></a>}
    </>
  );
};

export const OrderHistory = () => (
  <Screen<Data> id="19-order-history" path="/api/orders" back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Order history' }} loading={<Skeleton blocks={[[38, 8], [32, 12], [79, 14, 'wide'], [129, 14, 'wide'], [129, 14, 'wide'], [42, 14, 'wide']]} />}>
    {data => <Ready data={data} />}
  </Screen>
);
