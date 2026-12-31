import { useState } from 'react';
import type { Ticket as Data } from '@pentad/shared/schemas';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { money, plainPct, price } from '@pentad/core/format';
import { ticket } from '@pentad/core/ticket';
import { Action } from '../components/action.tsx';
import { Icon } from '../components/icon.tsx';
import { priceWords } from '../components/last-price.tsx';
import { KeyValues, Logo } from '../components/parts.tsx';
import { Screen, Skeleton } from '../components/screen.tsx';
import { More } from '../components/short.tsx';
import { useAmount } from '../hidden.ts';
import { apiPath, assetPath } from '../routes.ts';

type Side = 'buy' | 'sell';
const PARTS_OF = [100, 200, 400] as const;
/** "4096.5" as "4,096.5", while it is typed. */
const grouped = (typed: string): string => typed.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ',');

const Ready = ({ data, offline }: { data: Data; offline: boolean }) => {
  const [side, turn] = useState<Side>(new URLSearchParams(location.search).get('side') === 'sell' ? 'sell' : 'buy');
  const [typed, type] = useState(''), [problem, tell] = useState<string | null>(null);
  const amount = useAmount(), { symbol, unit } = data;
  const { most, order } = ticket(data, BigInt(Math.round(Number(typed || '0') * 100)));
  const put = (cents: bigint): void => { tell(null); type(String(cents / 100n)); };
  const buy = side === 'buy', nothing = !buy && data.held_qty === null;
  return (
    <div className="order-form">
      <div className="ident big"><Logo symbol={symbol} mark={data.logo} size={40} /><div className="row-main"><div className="ident-name">{data.name}</div><div className="sub">{`${symbol} · ${priceWords(data)}`}</div></div></div>
      <div className="seg2 sides" role="group" aria-label="Side">{(['buy', 'sell'] as const).map(s => <button key={s} type="button" className={s === side ? 'on' : ''} aria-pressed={s === side} onClick={() => { tell(null); turn(s); }}>{s === 'buy' ? 'Buy' : 'Sell'}</button>)}</div>
      {buy ? (
        <>
          <div className="card spend">
            <label htmlFor="spend">For how much?</label>
            <div className="spend-in"><span>$</span><input id="spend" inputMode="decimal" enterKeyHint="done" autoComplete="off" placeholder="0" maxLength={12} style={{ width: `${Math.max(1, grouped(typed).length) * 0.68}em` }} value={grouped(typed)} onChange={e => { const next = e.target.value.replaceAll(',', ''); tell(null); if (/^\d{0,8}(\.\d{0,2})?$/.test(next)) type(next); }} /></div>
            <span className="sub">{order ? `${order.qty} ${unit}` : `Up to ${amount(Number(most))}`}</span>
            <div className="chips">{PARTS_OF.map(b => <button key={b} type="button" className="chip" onClick={() => put(BigInt(data.value_cents) * BigInt(b) / 10_000n)}>{plainPct(BigInt(b))}</button>)}<button type="button" className="chip" onClick={() => put(most)}>Most</button></div>
          </div>
          <KeyValues rows={[
            ['Order type', 'Limit, for today'], ['Highest price', price(order?.limit ?? formatDecimal(parseDecimal(data.limit_price)))], ['Stop-loss', price(data.stop_price)],
            ['Of your portfolio after', order ? plainPct(order.weightBps) : '—'], ['Cash after', order ? amount(Number(BigInt(data.cash_cents) - order.costCents)) : amount(data.cash_cents)],
          ]} />
          <p className="note small"><Icon name="shield-check" size={16} /><span>The same limits as for the agents.</span><More about="the limits"><p>{`At most ${plainPct(BigInt(data.max_position_bps))} in one name, a stop-loss on every buy, and three new trades a day.`}</p></More></p>
          <Action look="primary" busy={false} off={!order || order.costCents > most} offline={offline} problem={order && order.costCents > most ? `The most now is ${money(most)}.` : problem} onClick={() => tell('This is sample data. Nothing is sent.')}>Review buy</Action>
        </>
      ) : nothing ? <p className="plain">{`You don\u2019t own ${symbol}.`}</p> : (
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
  <Screen<Data> id="64-order" prices={() => [symbol]} path={apiPath('assets', symbol, '/ticket')} back={{ label: symbol, to: assetPath(symbol) }} title={{ text: 'Buy or sell' }} missing="Buying and selling by hand is not in use here." loading={<Skeleton blocks={[[52, 9], [36, 14], [170, 14], [150, 12], [48, 18]]} />}>
    {(data, offline) => <Ready data={data} offline={offline} />}
  </Screen>
);
