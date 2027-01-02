import { useCallback, useState } from 'react';
import type { OwnOrderBody, OwnOrderResult, Ticket as Data } from '@pentad/shared/schemas';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { plainPct, price } from '@pentad/core/format';
import { centsOf, ticket } from '@pentad/core/ticket';
import { Action } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { priceWords } from '../components/last-price.tsx';
import { Checks, Chevron, KeyValues, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More, Short } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { useChange } from '../change.ts';
import { go, Link } from '../router.tsx';
import { apiPath, assetPath, proposalPath } from '../routes.ts';

const PARTS_OF = [100, 200, 400] as const;
/** "4096.5" as "4,096.5", while it is typed. */
const grouped = (typed: string): string => typed.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ',');

type Why = NonNullable<Data['why_not']>['code'];
/** Why no order can be made now, and what opens from there. No button stands under it: nothing here could be sent (ADR-036). */
const WHY_NOT: Record<Why, readonly [line: string, more: string | null, link?: readonly [label: string, to: string]]> = {
  practice: ['Orders by hand are not open yet', 'They open when your paper account at Alpaca is connected, and that waits for your word. Until then nothing can be sent from here.', ['About practice evenings', '/help/evening/practice-evenings']],
  not_connected: ['Your Alpaca account is not connected yet', 'Until it is, nothing can be bought or sold from here.'],
  stopped: ['Trading is stopped', 'No order is made while it is, yours neither.', ['Open Agents', '/agents']],
  buys_stopped: ['Buying is stopped for now', 'What you hold can still be sold.', ['Open Risk dashboard', '/risk']],
  own_waiting: ['Your own order is waiting for you', 'One waits at a time.'],
  own_open: ['Your last buy is still open', 'One buy of your own at a time. The next can begin when it has filled or ended.', ['Open Order history', '/orders']],
  not_on_list: ['Pentad does not buy this one', 'It is not on the list of stocks and coins that is in use.'],
  no_price: ['No price of now for it', 'An order needs one. Try again in a minute.'],
  not_read: ['Alpaca does not answer', 'So it is not known what you hold. Try again in a minute.'],
  ticker_unclear: ['This share may have a new ticker', 'It is not sold by a guess. You can look at it in Alpaca.'],
  tries_used: ['No more tries today', 'Twenty a day. The next can begin after midnight, UK time.'],
  evening_run: ['The evening run is at work', 'Try again when it has ended.', ['Open Daily run', '/runs/latest']],
};
const WhyNot = ({ why }: { why: NonNullable<Data['why_not']> }) => {
  const [line, more, link] = WHY_NOT[why.code], to = why.proposal_id === null ? link : (['Open Review order', proposalPath(why.proposal_id, 'review')] as const);
  return <div className="whynot"><Short role="status" line={line} more={more && <p>{more}</p>} />{to && <Link className="btn outline block left" to={to[1]}>{to[0]}<Chevron /></Link>}</div>;
};

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [typed, type] = useState(''), [told, tell] = useState<string | null>(null), [blocked, block] = useState<OwnOrderResult | null>(null);
  const amount = useAmount(), { symbol, unit, value_cents: value, cash_cents: cash, limit_price: limit, stop_price: stop } = data;
  const { change, busy, problem: failed, clear } = useChange(useCallback((r: OwnOrderResult) => { if (r.outcome === 'ready') go(proposalPath(r.proposal_id, 'review')); else block(r); }, []));
  const fresh = (): void => { tell(null); block(null); clear(); };
  /** It is only proposed here. The passkey confirms it on the next screen. */
  const propose = (body: OwnOrderBody): void => { fresh(); if (data.sample) tell('This is sample data. Nothing is sent.'); else void change(apiPath('assets', symbol, '/order'), { body }); };
  const known = value !== null && cash !== null && limit !== null && stop !== null ? { ...data, value_cents: value, cash_cents: cash, limit_price: limit, stop_price: stop } : null;
  const spend = centsOf(typed), { most, order } = known ? ticket(known, spend) : { most: 0n, order: null };
  const put = (cents: bigint): void => { fresh(); type(String(cents / 100n)); };
  // What is held can only be sold, and what isn't can only be bought. So the address says no side (ADR-036, rule 1).
  const held = data.held_qty, problem = told ?? failed;
  const why = data.why_not ?? (held === null && !known ? { code: 'no_price' as const, proposal_id: null } : null);
  return (
    <div className="order-form">
      <div className="ident big"><Logo symbol={symbol} mark={data.logo} size={40} /><div className="row-main"><div className="ident-name">{data.name}</div><div className="sub">{`${symbol} · ${priceWords(data)}`}</div></div></div>
      {why ? <WhyNot why={why} /> : (
        <>
          {held === null && known ? (
            <>
              <div className="card spend">
                <label htmlFor="spend">For how much?</label>
                <div className="spend-in"><span>$</span><input id="spend" inputMode="decimal" enterKeyHint="done" autoComplete="off" placeholder="0" maxLength={12} style={{ width: `${Math.max(1, grouped(typed).length) * 0.68}em` }} value={grouped(typed)} onChange={e => { const next = e.target.value.replaceAll(',', ''); fresh(); if (/^\d{0,8}(\.\d{0,2})?$/.test(next)) type(next); }} /></div>
                <span className="sub">{order ? `${order.qty} ${unit}` : `Up to ${amount(Number(most))}`}</span>
                <div className="chips">{PARTS_OF.map(b => <button key={b} type="button" className="chip" onClick={() => put(BigInt(known.value_cents) * BigInt(b) / 10_000n)}>{plainPct(BigInt(b))}</button>)}<button type="button" className="chip" onClick={() => put(most)}>Most</button></div>
              </div>
              <KeyValues rows={[
                ['Order type', 'Limit'], ['Good for', 'One US session'], ['Highest price', price(order?.limit ?? formatDecimal(parseDecimal(known.limit_price)))], ['Stop-loss', price(known.stop_price)],
                ['Of your portfolio after', order ? plainPct(order.weightBps) : '—'], ['Cash after', order ? amount(Number(BigInt(known.cash_cents) - order.costCents)) : amount(known.cash_cents)],
              ]} />
              <p className="note small"><Icon name="shield-check" size={16} /><span>The same limits as for the agents.</span><More about="the limits"><p>{`At most ${plainPct(BigInt(data.max_position_bps))} in one stock or coin, and three new trades a day. Every buy gets a stop-loss, an order that sells when the price falls too far.`}</p></More></p>
              <Action look="primary" busy={busy} off={!order || order.costCents > most} offline={offline} problem={order && order.costCents > most ? `The most now is ${amount(Number(most))}.` : problem} onClick={() => propose({ side: 'buy', amount_cents: Number(spend) })}>Review buy</Action>
            </>
          ) : held !== null && (
            <>
              <KeyValues rows={[['You sell', `All ${held} ${unit}`], ['Worth about', data.held_cents === null ? '—' : amount(data.held_cents)], ['Order type', 'Market'], ['Stop-loss', 'Ends with the sale']]} />
              <Action look="danger" busy={busy} offline={offline} problem={problem} onClick={() => propose({ side: 'sell' })}>Review sale</Action>
            </>
          )}
          {blocked && <div role="alert">{blocked.risk.checks.filter(c => !c.ok).map(c => <Short key={c.key} look="c-coral" line={c.title ?? c.label} more={c.text && <p>{c.text}</p>} />)}{blocked.reasons.map(r => <p key={r} className="plain c-coral">{r}</p>)}<p className="strongline">{blocked.message}</p><Checks checks={blocked.risk.checks} /></div>}
          <p className="foot">{`Your passkey confirms it.${data.mode === 'paper' ? ' No real money moves.' : ''}`}</p>
        </>
      )}
    </div>
  );
};

export const Order = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="64-order" prices={() => [symbol]} path={apiPath('assets', symbol, '/ticket')} back={{ label: symbol, to: assetPath(symbol) }} title={{ text: 'Your own order' }} missing="Buying and selling by hand is not in use here." loading={<Skeleton blocks={[[52, 9], [36, 14], [170, 14], [150, 12], [48, 18]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
