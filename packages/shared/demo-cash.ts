// Screen 24 from the mockup's sample portfolio: it began with $100,000, and what isn't in the three holdings was made on KITE.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { BrokerPage, Cash, CashFilter } from './schemas/index.ts';
import { cents, envelope, named, type Mode } from './demo-common.ts';

const START = 10_000_000, { cash, holdings } = demo.portfolio;
const cost = (symbol: string): number => { const h = holdings.find(x => x.symbol === symbol)!; return -Math.round(h.qty * h.avg_cost * 100); };
const SOLD = 251_000, KITE = cents(cash) - START - SOLD - cost('HELX') - cost('MERI') - cost('ORBT');
const MOVED: readonly [at: string, what: 'bought' | 'sold', symbol: string, qty: string, amount: number][] = [
  ['2026-12-02T14:31:00Z', 'bought', 'KITE', '100', KITE], ['2026-12-09T14:33:00Z', 'bought', 'HELX', '50', cost('HELX')], ['2026-12-18T14:31:00Z', 'bought', 'ORBT', '100', cost('ORBT')],
  ['2026-12-18T14:32:00Z', 'bought', 'MERI', '40', cost('MERI')], ['2026-12-23T15:02:00Z', 'sold', 'KITE', '100', SOLD],
];

/** Screen 44: connected, the account as Pentad needs it, and its records the same as Alpaca's. */
export const demoBrokerPage = (mode: Mode): BrokerPage => ({
  ...envelope(mode), state: 'ok', answered_at: demo.meta.as_of, live_locked: demo.broker.live_locked, allows: { trading: true, fractions: true, shorting: false, borrowing: false },
  buying_power_cents: demoCash(mode).buying_power_cents, compared: { state: 'match', compared_at: demo.meta.as_of, failed_at: null },
});

export function demoCash(mode: Mode, filter: CashFilter = 'all', name = ''): Cash {
  let after = START;
  const items = MOVED.map(([at, what, symbol, qty, amount], k) => ({ id: `fill:${k + 1}`, at, day_only: false, what, name: named(symbol), qty, amount_cents: amount, after_cents: (after += amount), order: `demo-${symbol.toLowerCase()}` })).reverse();
  const held = cents(cash), reserved = cents(demo.order_status.cash_reserved);
  return {
    ...envelope(mode), connected: true, at_alpaca_cents: held, by_records_cents: held, reserved_cents: reserved, buying_power_cents: held - reserved, start: { at: '2026-11-30T21:00:00Z', cents: START },
    items: items.filter(i => (filter === 'all' || filter === 'trades') && (name === '' || i.name.symbol === name)), next: null,
  };
}
