import { useState } from 'react';
import { money } from '@pentad/core/format';
import { Dot, Level, placeOf } from './sketch.tsx';

const PAID = 100, SHARES = 10, FROM = 2, TO = 20;
/** Two invented weeks. The first dips by 5% and then rises; the second falls and doesn't come back. */
const WEEKS = {
  dip: { label: 'A dip', prices: [100, 101.5, 100.5, 98, 96.5, 95, 96, 98.5, 100, 102, 103.5, 105, 107, 109, 112] },
  fall: { label: 'A fall', prices: [100, 99, 101, 100, 97, 95.5, 96.5, 93, 90, 87.5, 84, 80, 77, 74, 70] },
} as const;
type Week = keyof typeof WEEKS;
const dollars = (v: number): string => money(BigInt(Math.round(Math.abs(v) * 100))).replace('.00', '');

/** Where the price first reaches the line, between two points. */
export function soldAt(prices: readonly number[], stop: number): number | null {
  const k = prices.findIndex(p => p <= stop);
  return k < 1 ? null : k - 1 + (prices[k - 1]! - stop) / (prices[k - 1]! - prices[k]!);
}
export function outcome(week: Week, pct: number): { up: boolean; now: string; text: string } {
  const { prices } = WEEKS[week], stop = PAID * (1 - pct / 100), last = prices.at(-1)!, lost = dollars((PAID - stop) * SHARES);
  if (soldAt(prices, stop) === null) return { up: true, now: `+${dollars((last - PAID) * SHARES)}`, text: 'The dip stayed above your line. It’s still yours, and it rose.' };
  return week === 'dip' ? { up: false, now: `−${lost}`, text: `Sold at ${dollars(stop)}, in an ordinary dip. Then it rose to ${dollars(last)} without you.` }
    : { up: false, now: `−${lost}`, text: `Sold at ${dollars(stop)}. Without a stop-loss it would be −${dollars((PAID - last) * SHARES)}.` };
}

/** The line is the finger's: how far below the price paid. Both weeks show what it does, and neither has one right place. */
export function TryStop() {
  const [week, turn] = useState<Week>('dip'), [pct, move] = useState(3);
  const { prices } = WEEKS[week], stop = PAID * (1 - pct / 100), { x, y } = placeOf([PAID * (1 - TO / 100), ...prices, 112], prices.length);
  const sold = soldAt(prices, stop), until = sold === null ? prices.length : Math.floor(sold) + 1, { up, now, text } = outcome(week, pct);
  const before = prices.slice(0, until).map((p, k): [number, number] => [x(k), y(p)]), cut: [number, number] | null = sold === null ? null : [x(sold), y(stop)];
  const path = (all: readonly (readonly [number, number])[]): string => all.map(([a, b], k) => `${k ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join(' ');
  return (
    <div className="try">
      <div className="seg2" role="group" aria-label="What happens">{(Object.keys(WEEKS) as Week[]).map(w => <button key={w} type="button" className={w === week ? 'on' : ''} aria-pressed={w === week} onClick={() => turn(w)}>{WEEKS[w].label}</button>)}</div>
      <svg className="sketch" viewBox="0 0 340 214" role="img" aria-label={`The price starts at $100 and ends at ${dollars(prices.at(-1)!)}. ${text}`}>
        {cut && <path className="after" d={path([cut, ...prices.slice(until).map((p, k): [number, number] => [x(until + k), y(p)])])} />}
        <path className="ln" d={path(cut ? [...before, cut] : before)} />
        <Level y={y(stop)} label={`Stop-loss ${dollars(stop)}`} stop />
        {cut && <Dot at={cut} label="Sold" />}
      </svg>
      <label className="try-by"><span>Below what you paid</span><b>{`${pct}%`}</b><input type="range" min={FROM} max={TO} value={pct} aria-valuetext={`${pct}%`} onChange={e => move(Number(e.target.value))} /></label>
      <p className="try-says" role="status"><b className={up ? 'c-mint' : 'c-coral'}>{now}</b><span>{text}</span></p>
    </div>
  );
}
