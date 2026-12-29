// The API's answers in demo mode, built from the mockup's sample data (ARC-008, API-006).
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Today } from './schemas/index.ts';

const cents = (dollars: number): number => Math.round(dollars * 100);
const bps = (pct: number): number => Math.round(pct * 100);
type Mark = Today['watchlist'][number]['signals']['F'];

/** Screen 01 from the mockup's sample data (ARC-008). */
export function demoToday(mode: Today['mode']): Today {
  const waiting = demo.proposals.filter(p => p.status === 'awaiting_approval');
  const [first] = waiting;
  const held = new Set(demo.portfolio.holdings.map(h => h.symbol));
  return {
    as_of: demo.meta.as_of, mode, sample: true,
    portfolio: { value_cents: cents(demo.portfolio.value), since_start_bps: bps(demo.portfolio.since_start_pct), benchmark_bps: bps(demo.portfolio.benchmark_pct) },
    equity: { pentad_cents: demo.equity.pentad.map(cents), benchmark_cents: demo.equity.benchmark.map(cents) },
    run: { status: demo.run.status as 'complete', done: demo.run.researched.done, total: demo.run.researched.total, finished_at: demo.meta.as_of },
    proposals: { waiting: waiting.length, first: first ? { side: first.side as 'buy', symbol: first.symbol, weight_bps: bps(first.weight_pct) } : null },
    watchlist: demo.watchlist.items.map(({ symbol, signals, call }) => {
      const asset = demo.assets[symbol as keyof typeof demo.assets];
      return {
        symbol, sub: asset.sub, held: held.has(symbol),
        signals: { F: signals.F as Mark, S: signals.S as Mark, T: signals.T as Mark },
        price: asset.price.toFixed(2), change_bps: bps(asset.change_pct), call: call.toLowerCase() as 'buy' | 'hold' | 'sell', logo: asset.logo,
      };
    }),
  };
}
