// Screens 25, 26, 27 and 43 from the mockup's sample portfolio.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Allocation, ClosedPositions, Performance, PortfolioHistory, ProfitLoss, ScoreRange } from './schemas/index.ts';
import { SECTORS } from './demo-markets.ts';
import { assetOf, cents, envelope, named, type Mode } from './demo-common.ts';

const { value, cash, holdings } = demo.portfolio;
const weight = (dollars: number): number => Math.round((dollars / value) * 10_000);
const isCoin = (symbol: string): boolean => assetOf(symbol).class === 'crypto';
const labelOf = (symbol: string): string => (isCoin(symbol) ? 'Coins' : sectorOf(symbol) ?? 'No sector known');
const sectorOf = (symbol: string): string | null => SECTORS[symbol] ?? null;

export function demoAllocation(mode: Mode): Allocation {
  const sectors = new Map<string, number>();
  for (const h of holdings) { const label = labelOf(h.symbol); sectors.set(label, (sectors.get(label) ?? 0) + h.value); }
  const of = (coins: boolean): number => holdings.filter(h => isCoin(h.symbol) === coins).reduce((sum, h) => sum + h.value, 0);
  return {
    ...envelope(mode), valued_at: envelope(mode).as_of, total_cents: cents(value), not_valued: [], cash: { value_cents: cents(cash), weight_bps: weight(cash) },
    names: holdings.map(h => ({ ...named(h.symbol), class: isCoin(h.symbol) ? 'coin' as const : 'share' as const, sector: sectorOf(h.symbol), value_cents: cents(h.value), weight_bps: weight(h.value), over_limit: false })),
    classes: [{ label: 'Shares', value_cents: cents(of(false)), weight_bps: weight(of(false)) }, { label: 'Coins', value_cents: cents(of(true)), weight_bps: weight(of(true)) }], sectors: [...sectors].sort((a, b) => b[1] - a[1]).map(([label, v]) => ({ label, value_cents: cents(v), weight_bps: weight(v) })), max_position_bps: 1000,
  };
}

/** The sample began with $100,000: what is not in the three holdings was made on KITE, the one name it has sold. Every range shows the same. */
export function demoProfitLoss(mode: Mode, range: ScoreRange): ProfitLoss {
  const start = 10_000_000, open = holdings.reduce((sum, h) => sum + cents(h.return_abs), 0), made = cents(value) - start - open;
  return {
    ...envelope(mode), range, period: { from: '2026-11-30', to: '2026-12-28', from_cents: start, to_cents: cents(value) },
    parts: { change_cents: cents(value) - start, made_cents: made, open_cents: open, gain_cents: made + open, income_cents: 0, fees_cents: 0, paid_cents: 0, not_explained_cents: 0 },
    cost_not_known: [], not_explained: { names: [], cash_cents: 0 },
    names: [{ symbol: 'KITE', made_cents: made, open_cents: 0 }, ...holdings.map(h => ({ symbol: h.symbol, made_cents: 0, open_cents: cents(h.return_abs) }))].map(({ symbol, ...n }) => ({ ...named(symbol), ...n, gain_cents: n.made_cents + n.open_cents })).sort((a, b) => b.gain_cents - a.gain_cents),
  };
}

/** Screen 31: KITE, for what Profit and loss says it made. The mockup shows its sale; its buy is on the day the sample began. */
export function demoClosedPositions(mode: Mode): ClosedPositions {
  const gain = demoProfitLoss(mode, 'all').parts!.made_cents!, sold = cents(demo.orders.flatMap(d => d.items).find(o => o.title === 'Sell KITE')!.amount!);
  return { ...envelope(mode), next: null, not_told: [], items: [{ id: 'KITE:1', at: '2026-12-23T15:00:00Z', from: '2026-11-30T15:00:00Z', name: named('KITE'), fills: 2, bought_cents: sold - gain, sold_cents: sold, gain_cents: gain, gain_bps: Math.trunc((gain * 10_000) / (sold - gain)) }] };
}

/** The closes of the sample's line, a session each, ending on the day of its run. Only the last one has its holdings stored, so the days before it lead nowhere. */
export function demoPortfolioHistory(mode: Mode, day: string | null): PortfolioHistory {
  const dates = ['2026-12-28', '2026-12-24', '2026-12-23', '2026-12-22', '2026-12-21'], values = demo.equity.pentad.slice(-dates.length).reverse().map(cents), last = dates[0]!;
  return {
    ...envelope(mode), days: dates.map((date, k) => ({ date, value_cents: values[k]!, change_cents: values[k + 1] === undefined ? null : values[k]! - values[k + 1]! })),
    day: (day ?? last) !== last ? null : {
      date: last, taken_at: '2026-12-28T21:00:00Z', value_cents: cents(value), cash_cents: cents(cash), since: dates[1]!, events: [],
      holdings: holdings.map(h => ({ ...named(h.symbol), qty: String(h.qty), value_cents: cents(h.value), weight_bps: weight(h.value) })),
    },
  };
}

/** Right and final checks that make the sample's per cent on the Scorecard, which it gives alone: of 42 no whole number makes 61%. */
const CHECKS = { fundamentals: [25, 41], sentiment: [20, 42], technicals: [27, 41] } as const;

export function demoPerformance(mode: Mode, range: ScoreRange): Performance {
  const p = demoProfitLoss(mode, range), ENOUGH = 10;
  const few = { ranked: false }, sold = (symbol: string): number => (symbol === 'KITE' ? 1 : 0), by = <T extends { symbol: string }>(all: T[]): T[] => [...all].sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
  const recent = demo.scorecard.recent.filter(r => r.grade !== 'open'), symbols = [...new Set(recent.map(r => r.symbol))];
  const labels = [...new Set(p.names.map(n => labelOf(n.symbol)))].sort();
  return {
    ...envelope(mode), range, period: { from: p.period!.from, to: p.period!.to }, enough: ENOUGH,
    right: {
      checks: (['technicals', 'fundamentals', 'sentiment'] as const).map(check => ({ check, right: CHECKS[check][0], final: CHECKS[check][1], ranked: true })),
      names: by(symbols.map(symbol => ({ ...named(symbol), right: recent.filter(r => r.symbol === symbol && r.grade === 'right').length, final: recent.filter(r => r.symbol === symbol).length, ...few }))), sectors: [],
    },
    earned: {
      names: by(p.names.map(({ symbol, sub, logo, gain_cents }) => ({ symbol, sub, logo, gain_cents: gain_cents!, sales: sold(symbol), ...few }))), left_out: [],
      sectors: labels.map(label => { const own = p.names.filter(n => labelOf(n.symbol) === label); return { label, gain_cents: own.reduce((sum, n) => sum + n.gain_cents!, 0), sales: own.reduce((sum, n) => sum + sold(n.symbol), 0), ...few }; }),
    },
  };
}
