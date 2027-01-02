import { useCallback, useState } from 'react';
import type { CancelResult, OrderStatus as Data } from '@pentad/shared/schemas';
import { money, price, signedMoney, signedPct, ukClock, ukSession } from '@pentad/core/format';
import { refresh } from '../api.ts';
import { useChange } from '../change.ts';
import { Action, Confirm } from '../components/action.tsx';
import { Icon, type IconName } from '../components/icon.tsx';
import { Chevron, Heading, LinkRow, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { Link } from '../router.tsx';
import { account, nameLink, orderState, TYPES, what } from '../words.ts';
import { apiPath, proposalPath } from '../routes.ts';

type Step = Data['timeline'][number];
const MARKS: Record<Step['state'], readonly [IconName, string]> = { done: ['circle-check', 'c-mint'], waiting: ['clock', 'c-amber'], todo: ['circle', 'muted'] };
const STEPS: Record<Step['step'], string> = {
  checks_passed: 'Risk checks passed', approved: 'Approved by you', waiting_open: 'Waiting for market open', awaiting_fill: 'Awaiting fill',
  partly_filled: 'Partly filled', checking: 'Checking with Alpaca', filled: 'Filled', cancelled: 'Cancelled', expired: 'Not filled by the close', rejected: 'Rejected by Alpaca',
};
const ENDED = new Set<Step['step']>(['cancelled', 'expired', 'rejected']);

/** A coin trades all day and night: its order has no close to end at. */
const ended = (s: Step, part: boolean, coin: boolean): string => (s.step === 'expired' ? (part ? `The rest was not filled${coin ? '' : ' by the close'}` : coin ? 'Not filled: the order ran out' : STEPS.expired) : part && ENDED.has(s.step) ? `${STEPS[s.step]}: the rest` : STEPS[s.step]);

const Row = ({ s, asOf, reason, part, coin }: { s: Step; asOf: string; reason: string | null; part: boolean; coin: boolean }) => {
  const [icon, colour] = s.step === 'rejected' ? (['circle-x', 'c-coral'] as const) : ENDED.has(s.step) ? (['circle-x', 'muted'] as const) : MARKS[s.state];
  const note = s.step === 'rejected' ? reason : s.opens_at && `Next US session · ${ukSession(s.opens_at, asOf)}`;
  const body = <><span className={colour}><Icon name={icon} size={24} /></span><div className="row-main"><div className={`tl-title ${s.state === 'todo' ? 'dim' : ''}`}>{ended(s, part, coin)}</div>{note && <div className="sub">{note}</div>}</div>{s.at && <span className="tl-time">{ukClock(s.at)}</span>}</>;
  const look = `tl-row ${note ? 'has-note' : ''}`;
  return <li>{s.step === 'checks_passed' ? <Link className={look} to="/agents">{body}</Link> : <div className={look}>{body}</div>}</li>;
};

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [said, setSaid] = useState<CancelResult | null>(null);
  const [asking, ask] = useState(false);
  const { change, busy, problem } = useChange(useCallback((a: CancelResult) => { setSaid(a); refresh(); }, []));
  const amount = useAmount();
  const close = useCallback(() => ask(false), []);
  const { order: o, mode } = data;
  const [label, look] = orderState(o);
  const paper = mode === 'paper' ? 'paper ' : '';
  return (
    <>
      <Link className="card ordercard status" to={nameLink(o)}>
        <div className="prop-top"><Logo symbol={o.symbol} mark={o.logo} size={36} /><div className="row-main"><div className="prop-title sm">{what(o)}</div><div className="sub">{`${o.origin === 'owner' ? 'Your' : o.order_type === null ? 'An' : TYPES[o.order_type]} order · ${account(mode)}`}</div></div><span className={`state ${look}`}>{o.status === 'queued' && <Icon name="clock" size={22} />}<span className={`call ${look}`}>{label}</span></span></div>
        <div className="prop-grid nob"><div><span className="lbl">{`Filled ${o.unit}`}</span><b>{`${o.filled_qty} of ${o.qty}`}</b></div><div><span className="lbl">{data.stop_price === null ? 'Limit price' : 'Stop price'}</span><b>{data.stop_price !== null ? price(data.stop_price) : data.limit_price === null ? 'Market' : price(data.limit_price)}</b></div></div>
        <div className="progress" aria-hidden="true"><i style={{ width: `${(Number(o.filled_qty) / Number(o.qty)) * 100}%` }} /></div>
        {data.average_price != null && <div className="reserved"><span>Average price</span><b>{price(data.average_price)}</b></div>}
        {data.average_price != null && o.amount_cents !== null && <div className="reserved"><span>Total</span><b>{money(BigInt(o.amount_cents))}</b></div>}
        {data.gain_cents != null && <div className="reserved"><span>{data.gain_cents < 0 ? 'Loss' : 'Gain'}</span><b className={data.gain_cents < 0 ? 'c-coral' : 'c-mint'}>{`${amount(data.gain_cents, signedMoney)}${data.gain_bps == null ? '' : ` (${signedPct(BigInt(data.gain_bps), 2)})`}`}</b></div>}
        {data.cash_reserved_cents !== 0 && <div className="reserved"><span>Cash reserved</span><b>{data.cash_reserved_cents === null ? '—' : amount(data.cash_reserved_cents)}</b></div>}
      </Link>
      {data.stop_price !== null && o.filled_qty !== '0' && <p className="strongline">Sold by your stop-loss.</p>}
      <Heading beside={data.can_cancel && data.limit_price !== null && <More about="the fill"><p>{`The order can only fill at ${price(data.limit_price)} or ${o.side === 'buy' ? 'lower' : 'higher'}. “Fill” means that it is carried out.`}</p></More>} right={<span className="muted">UK time</span>}>Order timeline</Heading>
      <ol className="timeline steps">{data.timeline.map((s, k) => <Row key={k} s={s} asOf={data.as_of} reason={data.reason} part={o.filled_qty !== '0'} coin={o.unit === 'units'} />)}</ol>
      {o.status === 'cancelling' && <Short role="status" line="Cancelling. It can still fill." more={<p>You cancelled this order, but Alpaca has not confirmed that yet. Until it does, the order can still be carried out.</p>} />}
      {data.stop_resting && <p className="note passline"><Icon name="shield-check" size={22} /><b>{`Stop-loss resting at ${price(data.stop_resting)}`}</b></p>}
      {said && <p className={`plain ${said.outcome === 'cancelled' ? '' : 'c-amber'}`} role="alert">{said.message}</p>}
      {data.unsent_proposal && <><p className="strongline">Alpaca did not get this order.</p><Link className="btn outline block left" to={proposalPath(data.unsent_proposal, 'review')}>Send it again<Chevron /></Link></>}
      <LinkRow to="/orders" icon="clock" label="Order history" look="wide tallrow" />
      {data.can_cancel && said?.outcome !== 'cancelled' && <Action look="danger" busy={busy} offline={offline} problem={problem} onClick={() => ask(true)}><Icon name="circle-x" size={22} />{`Cancel ${paper}order`}</Action>}
      {asking && (
        <Confirm
          ask={{ title: `Cancel this ${paper}order?`, body: `${what(o)}, ${o.qty} ${o.unit}${data.limit_price === null ? '' : ` at ${price(data.limit_price)}`}.`, yes: 'Cancel order', no: 'Keep order', danger: true }}
          onNo={close} onYes={() => { close(); void change(apiPath('orders', o.id, '/cancel')); }}
        />
      )}
    </>
  );
};

export const OrderStatus = ({ id }: { id: string }) => (
  <Screen<Data> id="18-order-status" about={d => (d.can_cancel ? [d.order.id, d.order.qty, d.limit_price] : null)} path={apiPath('orders', id)} back={{ label: 'Proposals', to: '/proposals' }} title={{ text: 'Order status', look: 'big' }} missing="There is no such order." loading={<Skeleton blocks={[[195, 13], [25, 22], [202, 15], [51, 16, 'wide'], [44, 14]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
