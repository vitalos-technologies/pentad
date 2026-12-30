// Screens 25 and 26 from the mockup's sample portfolio.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Allocation, ProfitLoss, ScoreRange } from './schemas/index.ts';
import { SECTORS } from './demo-markets.ts';
import { cents, envelope, named, type Mode } from './demo-common.ts';

const { value, cash, holdings } = demo.portfolio;
const weight = (dollars: number): number => Math.round((dollars / value) * 10_000);
const sectorOf = (symbol: string): string | null => SECTORS[symbol] ?? null;

export function demoAllocation(mode: Mode): Allocation {
  const sectors = new Map<string, number>();
  for (const h of holdings) { const label = sectorOf(h.symbol) ?? 'No sector known'; sectors.set(label, (sectors.get(label) ?? 0) + h.value); }
  const invested = holdings.reduce((sum, h) => sum + h.value, 0);
  return {
    ...envelope(mode), valued_at: envelope(mode).as_of, total_cents: cents(value), not_valued: [], cash: { value_cents: cents(cash), weight_bps: weight(cash) },
    names: holdings.map(h => ({ ...named(h.symbol), class: 'share' as const, sector: sectorOf(h.symbol), value_cents: cents(h.value), weight_bps: weight(h.value), over_limit: false })),
    classes: [{ label: 'Shares', value_cents: cents(invested), weight_bps: weight(invested) }], sectors: [...sectors].sort((a, b) => b[1] - a[1]).map(([label, v]) => ({ label, value_cents: cents(v), weight_bps: weight(v) })), max_position_bps: 1000,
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
