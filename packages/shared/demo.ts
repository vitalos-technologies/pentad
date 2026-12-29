// The API's answers in demo mode, built from the mockup's sample data (ARC-008, API-006).
import demo from './fixtures/demo.json' with { type: 'json' };
import charts from './fixtures/charts.json' with { type: 'json' };
import type { ChartRange, Menu, Portfolio, Position, Today } from './schemas/index.ts';

const cents = (dollars: number): number => Math.round(dollars * 100);
const bps = (pct: number): number => Math.round(pct * 100);
type Mode = Today['mode'];
type Mark = Today['watchlist'][number]['signals']['F'];

const envelope = (mode: Mode): { as_of: string; mode: Mode; sample: true } => ({ as_of: demo.meta.as_of, mode, sample: true });
const assetOf = (symbol: string): (typeof demo.assets)['NOVA'] => demo.assets[symbol as keyof typeof demo.assets];
const named = (symbol: string): { symbol: string; sub: string; logo: { bg: string; fg: string; glyph: string } } => ({ symbol, sub: assetOf(symbol).sub, logo: assetOf(symbol).logo });
const callOf = (call: string): 'buy' | 'hold' | 'sell' => call.toLowerCase() as 'buy' | 'hold' | 'sell';

/** Screen 01 from the mockup's sample data (ARC-008). */
export function demoToday(mode: Mode): Today {
  const waiting = demo.proposals.filter(p => p.status === 'awaiting_approval');
  const [first] = waiting;
  const held = new Set(demo.portfolio.holdings.map(h => h.symbol));
  return {
    ...envelope(mode),
    portfolio: { value_cents: cents(demo.portfolio.value), since_start_bps: bps(demo.portfolio.since_start_pct), benchmark_bps: bps(demo.portfolio.benchmark_pct) },
    equity: { pentad_cents: demo.equity.pentad.map(cents), benchmark_cents: demo.equity.benchmark.map(cents) },
    run: { status: demo.run.status as 'complete', done: demo.run.researched.done, total: demo.run.researched.total, finished_at: demo.meta.as_of },
    proposals: { waiting: waiting.length, first: first ? { side: first.side as 'buy', symbol: first.symbol, weight_bps: bps(first.weight_pct) } : null },
    watchlist: demo.watchlist.items.map(({ symbol, signals, call }) => {
      const asset = assetOf(symbol);
      return {
        ...named(symbol), held: held.has(symbol),
        signals: { F: signals.F as Mark, S: signals.S as Mark, T: signals.T as Mark },
        price: asset.price.toFixed(2), change_bps: bps(asset.change_pct), call: callOf(call),
      };
    }),
  };
}

/** Screen 02. */
export const demoMenu = (mode: Mode): Menu => ({
  ...envelope(mode),
  value_cents: cents(demo.portfolio.value), unread: demo.notifications.unread, run_status: demo.run.status as 'complete',
  live_locked: demo.broker.live_locked, alerts_symbol: demo.watchlist.items[0]?.symbol ?? null,
});

/** Screen 03. */
export const demoPortfolio = (mode: Mode): Portfolio => ({
  ...envelope(mode),
  value_cents: cents(demo.portfolio.value), since_start_bps: bps(demo.portfolio.since_start_pct),
  invested_cents: cents(demo.portfolio.invested), cash_cents: cents(demo.portfolio.cash),
  mix: demo.portfolio.holdings.map(h => ({ symbol: h.symbol, pct: h.mix_pct })),
  holdings: demo.portfolio.holdings.map(h => ({ ...named(h.symbol), value_cents: cents(h.value), return_bps: bps(h.return_pct) })),
});

/** The part of a line that a range shows. The mockup draws "All" only; the others are the end of the same line. */
const SHARE: Record<ChartRange, number> = { '1D': 0.08, '1W': 0.15, '1M': 0.3, '3M': 0.55, '1Y': 1, All: 1 };
const part = (line: readonly string[], range: ChartRange): string[] => line.slice(-Math.max(2, Math.round(line.length * SHARE[range])));

/** Screen 04, or null for a name that is not held. */
export function demoPosition(mode: Mode, symbol: string, range: ChartRange): Position | null {
  const h = demo.portfolio.holdings.find(x => x.symbol === symbol);
  if (!h) return null;
  const { name, unit } = assetOf(symbol);
  // The mockup draws MERI's line. The other two holdings borrow its shape, between their own cost and price.
  const line = charts.position_MERI, from = Number(line[0]), to = Number(line.at(-1));
  const prices = line.map(p => (h.avg_cost + ((Number(p) - from) / (to - from)) * (h.last - h.avg_cost)).toFixed(2));
  return {
    ...envelope(mode), ...named(symbol),
    name, unit: unit as 'shares', qty: String(h.qty),
    value_cents: cents(h.value), return_cents: cents(h.return_abs), return_bps: bps(h.return_pct),
    avg_cost: h.avg_cost.toFixed(2), last_price: h.last.toFixed(2), weight_bps: bps(h.weight_pct), stop_loss: h.stop_loss.toFixed(2),
    manager: { call: callOf(h.call), view: h.manager_view },
    series: { range, prices: part(prices, range) },
  };
}
