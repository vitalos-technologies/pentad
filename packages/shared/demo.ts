// The API's answers in demo mode, built from the mockup's sample data (ARC-008, API-006).
import demo from './fixtures/demo.json' with { type: 'json' };
import charts from './fixtures/charts.json' with { type: 'json' };
import type { ChartRange, Menu, Now, Portfolio, Position, Today, Names, Activity, ActivityFilter, NoticeChange, NoticeSettings, SearchIndex, Security } from './schemas/index.ts';
import { assetOf, bps, callOf, cents, envelope, named, weekdays, type Mark, type Mode } from './demo-common.ts';
import { demoNotifications } from './demo-reports.ts';
import { demoOrders, demoPasskeys } from './demo-trading.ts';

export { demoOutlets, type Mode } from './demo-common.ts';
export * from './demo-articles.ts';
export * from './demo-intelligence.ts';
export * from './demo-lines.ts';
export * from './demo-markets.ts';
export * from './demo-money.ts';
export * from './demo-news.ts';
export * from './demo-reports.ts';
export * from './demo-research.ts';
export * from './demo-cash.ts';
export * from './demo-trading.ts';

/** Screen 01 from the mockup's sample data (ARC-008). */
export function demoToday(mode: Mode): Today {
  const waiting = demo.proposals.filter(p => p.status === 'awaiting_approval');
  const [first] = waiting;
  const held = new Set(demo.portfolio.holdings.map(h => h.symbol));
  return {
    ...envelope(mode),
    portfolio: { value_cents: cents(demo.portfolio.value), since_start_bps: bps(demo.portfolio.since_start_pct), benchmark_bps: bps(demo.portfolio.benchmark_pct), last_day: null },
    equity: { days: weekdays(demo.equity.pentad.length, envelope(mode).as_of), pentad_cents: demo.equity.pentad.map(cents), benchmark_cents: demo.equity.benchmark.map(cents) },
    run: { status: demo.run.status as 'complete', done: demo.run.researched.done, total: demo.run.researched.total, finished_at: demo.meta.as_of, practice: false },
    proposals: { waiting: waiting.length, first: first ? { side: first.side as 'buy', symbol: first.symbol, weight_bps: bps(first.weight_pct) } : null },
    watchlist: demo.watchlist.items.map(({ symbol, signals, call }) => {
      const asset = assetOf(symbol);
      return {
        ...named(symbol), held: held.has(symbol),
        signals: { F: signals.F as Mark, S: signals.S as Mark, T: signals.T as Mark },
        price: asset.price.toFixed(2), change_bps: bps(asset.change_pct), priced_on: envelope(mode).as_of.slice(0, 10), priced_at: null, call: callOf(call),
      };
    }),
  };
}

/** Screen 02. */
export const demoMenu = (mode: Mode): Menu => ({
  ...envelope(mode),
  value_cents: cents(demo.portfolio.value), unread: demo.notifications.unread, run_status: demo.run.status as 'complete',
  live_locked: demo.broker.live_locked,
});

/** What an open page asks for. Nothing changes on the sample, so its mark stays the same. */
export const demoNow = (mode: Mode, refresh: boolean): Now => ({
  ...envelope(mode), refresh, unread: demo.notifications.unread, run: { status: demo.run.status as 'complete', done: null, total: null },
  waiting: demo.proposals.filter(p => p.status === 'awaiting_approval').length, open_orders: demoOrders(mode).orders.filter(o => ['checking', 'queued', 'cancelling', 'partly_filled'].includes(o.status)).length,
  stopped: demoOrders(mode).switch_on, safety: { why: null, buys_stopped: false, no_stop: [] }, mark: 'sample',
});

/** Screen 21: what the sample's orders, run and alert tell, newest first. It is one page. */
export function demoActivity(mode: Mode, filter: ActivityFilter = 'all', before?: string): Activity {
  const orders = demoOrders(mode).orders.map(o => {
    const { symbol, sub, logo } = o, filled = o.status === 'filled', what = `${o.side} ${symbol}`;
    const text = filled ? `${o.qty} ${symbol} ${o.side === 'sell' ? 'sold' : 'bought'} at $${(o.amount_cents! / 100 / Number(o.qty)).toFixed(2)}.` : o.status === 'cancelled' ? `The order to ${what} was cancelled.` : `Alpaca took the order to ${what}.`;
    return { id: `${o.status}:${o.id}`, kind: 'orders' as const, at: o.created_at, text, amount_cents: filled ? o.amount_cents : null, name: { symbol, sub, logo }, link: `/orders/${o.id}` };
  });
  const alerts = demoNotifications(mode).items.filter(n => n.kind === 'alert').map(n => ({ id: `notice:${n.id}`, kind: 'alerts' as const, at: n.at, text: 'NOVA crossed $410.', amount_cents: null, name: named('NOVA'), link: n.link }));
  const run = { id: 'run:demo:complete', kind: 'research' as const, at: demo.meta.as_of, text: 'The daily run finished.', amount_cents: null, name: null, link: '/runs/latest' };
  const place = (i: { at: string; id: string }): string => `${i.at}~${i.id}`;
  const items = [run, ...alerts, ...orders].sort((a, b) => (place(a) < place(b) ? 1 : -1));
  return { ...envelope(mode), next: null, items: items.filter(i => (filter === 'all' || i.kind === filter) && (before === undefined || place(i) < before)) };
}

/** Screen 03. */
export const demoPortfolio = (mode: Mode): Portfolio => ({
  ...envelope(mode), valued_at: envelope(mode).as_of,
  value_cents: cents(demo.portfolio.value), since_start_bps: bps(demo.portfolio.since_start_pct), last_day: null,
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
    ...envelope(mode), credit: null, ...named(symbol), valued_at: envelope(mode).as_of,
    name, unit: unit as 'shares', qty: String(h.qty),
    value_cents: cents(h.value), last_day: null, return_cents: cents(h.return_abs), return_bps: bps(h.return_pct),
    avg_cost: h.avg_cost.toFixed(2), last_price: h.last.toFixed(2), weight_bps: bps(h.weight_pct), stop_loss: h.stop_loss.toFixed(2),
    manager: { call: callOf(h.call), view: h.manager_view, run_id: 'demo' },
    series: { range, days: weekdays(part(prices, range).length, envelope(mode).as_of), prices: part(prices, range) },
  };
}

/** Screen 22: what Search looks through. */
export const demoSearch = (mode: Mode): SearchIndex => ({
  ...envelope(mode), more_orders: false,
  names: Object.keys(demo.assets).map(symbol => ({ ...named(symbol), name: assetOf(symbol).name, held: demo.portfolio.holdings.some(h => h.symbol === symbol), covered: true })),
  orders: demoOrders(mode).orders.map(({ id, symbol, side, status, filled_qty, created_at, outside }) => ({ id, symbol, side, status, filled_qty, created_at, outside })),
  decisions: demo.watchlist.items.map(w => ({ symbol: w.symbol, run_id: 'demo', call: callOf(w.call), at: demo.meta.as_of })),
});
export const demoNames = (mode: Mode): Names => ({ ...envelope(mode), names: Object.keys(demo.assets).map(named) });

/** Screen 45: the two samples of Agents. */
export const demoSecurity = (mode: Mode): Security => ({
  ...envelope(mode), standing: 'ok', code_since: demoPasskeys(mode).passkeys[0]!.created_at, code_waits: false,
  passkeys: demoPasskeys(mode).passkeys.map(({ name, created_at }, k) => ({ name, created_at, last_used: k === 0 ? { at: demoOrders(mode).orders.find(o => o.status === 'filled')!.created_at, for: 'order' } : null })),
});

/** Screen 42. The sample keeps nothing, so a change is answered as it was sent. */
export const demoNoticeSettings = (mode: Mode, change: NoticeChange = {}): NoticeSettings => ({ ...envelope(mode), muted: change.muted ?? [], quiet: change.quiet === undefined ? { from: '22:00', to: '07:00' } : change.quiet, quiet_chosen: true, proposal_alerts: true, devices: 1 });
