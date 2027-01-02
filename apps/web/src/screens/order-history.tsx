import { useCallback, useState } from 'react';
import type { Order, Orders as Data, OutsideAnswered, Question } from '@pentad/shared/schemas';
import { money, ukDay, ukWhen } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useSwitch } from '../change.ts';
import { Confirm, Reason, onEnter } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { Chevron, Chips, LinkRow, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { Link, useKept, useTyped, isSet, oneOf } from '../router.tsx';
import { apiPath, orderPath, positionPath } from '../routes.ts';
import { isPart, orderQty, orderState, TYPES, what } from '../words.ts';

const STATES = { All: null, Pending: ['checking', 'queued', 'cancelling', 'partly_filled'], Filled: ['filled'], Cancelled: ['cancelled', 'expired', 'rejected'] } as const satisfies Record<string, readonly Order['status'][] | null>;
type State = keyof typeof STATES;
const SIDES = { 'Buys and sells': null, Buys: 'buy', Sells: 'sell' } as const;
const DATES = { 'Any date': null, '7 days': 7, '30 days': 30 } as const;

/** A filled buy of a name still held opens its position; every other order opens its own status (design/navigation.md). */
const open = (o: Order): string => (o.status === 'filled' && o.side === 'buy' && o.held ? positionPath(o.symbol) : orderPath(o.id));

const Row = ({ o }: { o: Order }) => {
  const [label, look] = orderState(o);
  // A trade made outside has no order here to open: only the position it may have made.
  const opens = !o.outside || (o.held && o.side === 'buy');
  const row = (
    <>
      <Logo symbol={o.symbol} mark={o.logo} size={33} />
      <div className="row-main"><div className="tk">{what(o)}</div><div className="sub">{`${orderQty(o)} · ${o.outside || o.order_type === null ? 'Outside Pentad' : TYPES[o.order_type]}${o.origin === 'owner' ? ' · By you' : ''}`}</div></div>
      <div className="row-num"><div className="num">{o.amount_cents === null ? '—' : money(BigInt(o.amount_cents))}</div><div className={`st ${look}`}>{label}</div></div>{opens ? <Chevron /> : <span className="no-tap"><Chevron /></span>}
    </>
  );
  return opens ? <Link className="row ord" to={open(o)}>{row}</Link> : <div className="row ord">{row}</div>;
};

const NOT_ME = { title: 'Stop all trading?', body: 'If this was not you, someone else may be in your Alpaca account. Pentad cancels open orders and makes no new trade. Stop-losses stay in place and can still sell.', yes: 'Not me: stop trading', no: 'Go back', danger: true };
const nothing = (): void => { /* the read below says what is still open */ };

const Stopped = () => <p className="strongline" role="status">Trading is stopped. <Link className="c-lime" to="/agents">Open Agents</Link></p>;

/** Buying waits for this answer. "No" stops all trading, so like the switch every tap goes at once, and it asks once more. */
const Asked = ({ q, asOf, stopped, offline }: { q: Question; asOf: string; stopped: boolean; offline: boolean }) => {
  const [asking, ask] = useState(false);
  const [answered, setAnswered] = useState<OutsideAnswered | null>(null);
  const { change, busy, problem } = useSwitch(useCallback((a: OutsideAnswered) => { setAnswered(a); refresh(); }, []), nothing);
  const say = (mine: boolean): void => void change(apiPath('outside', q.id, '/answer'), { body: { mine } });
  return (
    <section className="card wide question" aria-label="Was this you?">
      <h2>Was this you?</h2>
      <p className="plain">{q.text}</p>
      <p className="sub">{`${ukWhen(q.at, asOf)} UK · Buying waits for your answer`}</p>
      {answered ? (answered.switch.on ? !stopped && <Stopped /> : <p className="strongline" role="status">Thank you.</p>) : (
        <div className="btn-row"><button type="button" className="btn outline" disabled={busy || offline} aria-busy={busy || undefined} onClick={() => say(true)}>Yes, it was me</button><button type="button" className="btn danger" disabled={offline} onClick={() => ask(true)}>No</button></div>
      )}
      <Reason offline={offline} problem={problem} />
      {asking && <Confirm ask={NOT_ME} onNo={() => ask(false)} onYes={() => { ask(false); say(false); }} />}
    </section>
  );
};

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [q, search] = useTyped(new URLSearchParams(window.location.search).get('q') ?? '');
  const [state, showState] = useKept<State>('state', 'All', oneOf(Object.keys(STATES)));
  const [more, showMore] = useKept('more', false, isSet);
  const [side, showSide] = useKept<keyof typeof SIDES>('side', 'Buys and sells', oneOf(Object.keys(SIDES)));
  const [dates, showDates] = useKept<keyof typeof DATES>('dates', 'Any date', oneOf(Object.keys(DATES)));
  const since = DATES[dates] === null ? 0 : Date.parse(data.as_of) - DATES[dates] * 86_400_000;
  const days = new Map<string, Order[]>();
  for (const o of data.orders) {
    const states: readonly Order['status'][] | null = STATES[state];
    if ((states && !states.includes(o.status) && !(state === 'Filled' && isPart(o))) || (SIDES[side] && o.side !== SIDES[side]) || !o.symbol.includes(q.trim().toUpperCase()) || Date.parse(o.created_at) < since) continue;
    const day = ukDay(o.created_at, data.as_of);
    days.set(day, [...(days.get(day) ?? []), o]);
  }
  return (
    <>
      {/* From the read, so that it stays when the answered question has left the list, until trading is on again. */}
      {data.switch_on && <Stopped />}
      {data.questions.map(q => <Asked key={q.id} q={q} asOf={data.as_of} stopped={data.switch_on} offline={offline} />)}
      <div className="field slim">
        <Icon name="search" size={22} /><input type="search" value={q} onChange={e => search(e.target.value)} onKeyDown={onEnter()} enterKeyHint="search" placeholder="Search by ticker" aria-label="Search by ticker" autoComplete="off" autoCapitalize="characters" /><i className="vr" />
        <button type="button" aria-expanded={more} aria-label="Date and side" onClick={() => showMore(!more)}><Icon name="settings-2" size={22} /></button>
      </div>
      {more && <><Chips label="Side" chips={Object.keys(SIDES) as (keyof typeof SIDES)[]} value={side} onChange={showSide} /><Chips label="Dates" chips={Object.keys(DATES) as (keyof typeof DATES)[]} value={dates} onChange={showDates} /></>}
      <Chips label="State" chips={Object.keys(STATES) as State[]} value={state} onChange={showState} />
      {days.size === 0 && <p className="plain">{data.orders.length === 0 ? 'No orders yet.' : 'No order matches.'}</p>}
      {[...days].map(([day, orders]) => <section key={day} className="card ordgroup wide"><h2 className="ord-date">{day}</h2>{orders.map(o => <Row key={o.id} o={o} />)}</section>)}
      {data.orders.length > 0 && <a className="card linkrow wide" href="/api/orders/export.csv" download><span className="lr-ic"><Icon name="download" size={24} /></span><b>Export activity</b><span className="lr-right">CSV</span><Chevron /></a>}
      <LinkRow to="/trades" icon="arrow-left-right" label="Trade ledger" look="wide" />
      <LinkRow to="/closed-positions" icon="briefcase-business" label="Closed positions" look="wide" />
    </>
  );
};

export const OrderHistory = () => (
  <Screen<Data> id="19-order-history" about={d => (d.questions.length ? d.questions : null)} path="/api/orders" back={{ label: 'Portfolio', to: '/portfolio' }} title={{ text: 'Order history' }} loading={<Skeleton blocks={[[38, 8], [32, 12], [79, 14, 'wide'], [129, 14, 'wide'], [129, 14, 'wide'], [42, 14, 'wide'], [44, 12, 'wide'], [44, 12, 'wide']]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
