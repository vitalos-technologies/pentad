import { useState } from 'react';
import type { Ticket as Data } from '@pentad/shared/schemas';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { plainPct, price } from '@pentad/core/format';
import { centsOf, ticket } from '@pentad/core/ticket';
import { Action } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { priceWords } from '../components/last-price.tsx';
import { KeyValues, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { apiPath, assetPath } from '../routes.ts';

const PARTS_OF = [100, 200, 400] as const;
/** "4096.5" as "4,096.5", while it is typed. */
const grouped = (typed: string): string => typed.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ',');

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [typed, type] = useState(''), [problem, tell] = useState<string | null>(null);
  const amount = useAmount(), { symbol, unit } = data;
  const { most, order } = ticket(data, centsOf(typed));
  const put = (cents: bigint): void => { tell(null); type(String(cents / 100n)); };
  // What is held can only be sold, and what isn't can only be bought. So the address says no side (ADR-036, rule 1).
  const buy = data.held_qty === null;
  return (
    <div className="order-form">
      <div className="ident big"><Logo symbol={symbol} mark={data.logo} size={40} /><div className="row-main"><div className="ident-name">{data.name}</div><div className="sub">{`${symbol} · ${priceWords(data)}`}</div></div></div>
      {buy ? (
        <>
          <div className="card spend">
            <label htmlFor="spend">For how much?</label>
            <div className="spend-in"><span>$</span><input id="spend" inputMode="decimal" enterKeyHint="done" autoComplete="off" placeholder="0" maxLength={12} style={{ width: `${Math.max(1, grouped(typed).length) * 0.68}em` }} value={grouped(typed)} onChange={e => { const next = e.target.value.replaceAll(',', ''); tell(null); if (/^\d{0,8}(\.\d{0,2})?$/.test(next)) type(next); }} /></div>
            <span className="sub">{order ? `${order.qty} ${unit}` : `Up to ${amount(Number(most))}`}</span>
            <div className="chips">{PARTS_OF.map(b => <button key={b} type="button" className="chip" onClick={() => put(BigInt(data.value_cents) * BigInt(b) / 10_000n)}>{plainPct(BigInt(b))}</button>)}<button type="button" className="chip" onClick={() => put(most)}>Most</button></div>
          </div>
          <KeyValues rows={[
            ['Order type', 'Limit'], ['Good for', 'One US session'], ['Highest price', price(order?.limit ?? formatDecimal(parseDecimal(data.limit_price)))], ['Stop-loss', price(data.stop_price)],
            ['Of your portfolio after', order ? plainPct(order.weightBps) : '—'], ['Cash after', order ? amount(Number(BigInt(data.cash_cents) - order.costCents)) : amount(data.cash_cents)],
          ]} />
          <p className="note small"><Icon name="shield-check" size={16} /><span>The same limits as for the agents.</span><More about="the limits"><p>{`At most ${plainPct(BigInt(data.max_position_bps))} in one stock or coin, and three new trades a day. Every buy gets a stop-loss, an order that sells when the price falls too far.`}</p></More></p>
          <Action look="primary" busy={false} off={!order || order.costCents > most} offline={offline} problem={order && order.costCents > most ? `The most now is ${amount(Number(most))}.` : problem} onClick={() => tell('This is sample data. Nothing is sent.')}>Review buy</Action>
        </>
      ) : (
        <>
          <KeyValues rows={[['You sell', `All ${data.held_qty} ${unit}`], ['Worth about', data.held_cents === null ? '—' : amount(data.held_cents)], ['Order type', 'Market'], ['Stop-loss', 'Ends with the sale']]} />
          <Action look="danger" busy={false} offline={offline} problem={problem} onClick={() => tell('This is sample data. Nothing is sent.')}>Review sale</Action>
        </>
      )}
      <p className="foot">{`Your passkey confirms it.${data.mode === 'paper' ? ' No real money moves.' : ''}`}</p>
    </div>
  );
};

export const Order = ({ symbol }: { symbol: string }) => (
  <Screen<Data> id="64-order" prices={() => [symbol]} path={apiPath('assets', symbol, '/ticket')} back={{ label: symbol, to: assetPath(symbol) }} title={{ text: 'Your own order' }} missing="Buying and selling by hand is not in use here." loading={<Skeleton blocks={[[52, 9], [36, 14], [170, 14], [150, 12], [48, 18]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
