// Screens 32, 33 and 34 from the mockup's sample data. What the sample does not hold is said to be missing, never made up.
import demo from './fixtures/demo.json' with { type: 'json' };
import { AUDIT, PARTS, type AgentReport, type AiUsage, type Audit, type AuditFilter, type AuditKind, type AuditRow, type Decision, type DecisionJournal, type ResearchCentre, type ResearchCheck, type ResearchName, type System } from './schemas/index.ts';
import { assetOf, bps, callOf, envelope, named, type Mark, type Mode } from './demo-common.ts';
import { demoAsset } from './demo-markets.ts';

const CHECKS = ['fundamentals', 'sentiment', 'technicals'] as const, LETTER = { fundamentals: 'F', sentiment: 'S', technicals: 'T' } as const;
const held = new Set(demo.portfolio.holdings.map(h => h.symbol));
const run = { id: 'demo', date: demo.meta.as_of.slice(0, 10), status: demo.run.status as 'complete', finished_at: demo.meta.as_of, practice: false };

/** Screen 32: the five pinned names, which are all the sample's evening looked at. */
export const demoResearchCentre = (mode: Mode): ResearchCentre => ({
  ...envelope(mode), credit: null, run, due: demo.run.researched.total, done: demo.run.researched.done, pinned: demo.watchlist.items.length, coins_only: false, compared_with: null,
  names: demo.watchlist.items.map(({ symbol, signals, call }): ResearchName => {
    const { research } = demoAsset(mode, symbol)!;
    return {
      ...named(symbol), pinned: true, held: held.has(symbol), call: callOf(call), changed: null, missing: [],
      checks: Object.fromEntries(CHECKS.map(k => [k, { sign: signals[LETTER[k]] as Mark, label: research[k].label }])) as ResearchName['checks'],
    };
  }),
});

/** Screen 33, or null for a name the sample's evening did not look at. */
export function demoAgentReport(mode: Mode, symbol: string): AgentReport | null {
  const pin = demo.watchlist.items.find(p => p.symbol === symbol);
  if (!pin) return null;
  const { research } = demoAsset(mode, symbol)!, t = symbol === 'NOVA' ? demo.research.NOVA.technicals : null, p = demo.proposals.find(x => x.symbol === symbol && x.status === 'awaiting_approval');
  const which = (sign: Mark): ResearchCheck[] => CHECKS.filter(k => pin.signals[LETTER[k]] === sign);
  return {
    ...envelope(mode), credit: null, ...named(symbol), name: assetOf(symbol).name, run,
    fundamentals: { verdict: research.fundamentals, from: null, had: null }, sentiment: { verdict: research.sentiment, from: null, had: null },
    technicals: { verdict: research.technicals, above_bps: t && bps(t.above_200d_pct), rising_weeks: t?.rising_weeks ?? null, average: t?.avg_200d.toFixed(2) ?? null },
    manager: { call: callOf(pin.call), weight_bps: p ? bps(p.weight_pct) : null, reason: null, note: null },
    signs: { plus: which('+'), equal: which('='), minus: which('-'), none: which('none') },
  };
}

/** Screen 34: the scorecard's recent calls, with the two proposals of the sample. */
export const demoDecisions = (mode: Mode): DecisionJournal => ({
  ...envelope(mode), credit: null, before: null,
  decisions: demo.scorecard.recent.map((c, k): Decision => {
    const call = callOf(c.title.split(' ')[0]!), p = demo.proposals.find(x => x.symbol === c.symbol && x.side === call), [, way, size] = /^(fell|rose) ([\d.]+)%$/.exec(c.move ?? '') ?? [];
    return {
      id: `call_demo_${k}`, ...named(c.symbol), run_id: 'demo', at: `2026-12-${String(Number.parseInt(c.date, 10)).padStart(2, '0')}T21:00:00Z`, practice: false, call, weight_bps: p ? bps(p.weight_pct) : null, reason: null, note: null,
      proposal: p ? { id: p.id, side: p.side as 'buy', status: p.status as 'blocked', expired_because: null, failed: p.risk.checks.filter(x => !x.ok) as NonNullable<Decision['proposal']>['failed'], answer: null } : null,
      order: null,
      grade: c.grade === 'open' ? null : { of: 'call', grade: c.grade as 'right', final: true, move_bps: way ? bps(Number(size)) * (way === 'fell' ? -1 : 1) : null, let_go: false },
    };
  }),
});

/** Screen 47. The sample's evening went well, and its broker is connected. */
export const demoSystem = (mode: Mode): System => ({ ...envelope(mode), parts: PARTS.map(part => ({ part, state: 'ok', last_good_at: envelope(mode).as_of })) });

/** Screen 49, from what the sample shows elsewhere: one order approved and sent, the five pins, and one alert. */
export function demoAudit(mode: Mode, filter?: AuditFilter): Audit {
  const { as_of } = envelope(mode), ago = (minutes: number): string => new Date(Date.parse(as_of) - minutes * 60_000).toISOString();
  const row = (n: number, minutes: number, kind: AuditKind, over: Partial<AuditRow> = {}): AuditRow => ({ id: `a:${n}`, at: ago(minutes), kind, name: null, side: null, order_id: null, device: null, cause: null, alert: null, names: null, ...over });
  const nova = { name: named('NOVA'), side: 'buy', order_id: 'demo' } as const;
  const rows = [
    row(6, 0, 'confirm', nova), row(5, 1, 'approve', nova), row(4, 60 * 26, 'alert_added', { name: named('NOVA'), alert: { direction: 'above', target: '410.00' } }), row(3, 60 * 27, 'pin'),
    row(2, 60 * 50, 'device_added', { device: 'iPhone' }), row(1, 60 * 51, 'passkey_added', { device: 'Phone' }),
  ];
  return { ...envelope(mode), rows: filter ? rows.filter(r => (AUDIT[filter] as readonly string[]).includes(r.kind)) : rows, before: null };
}

/** Screen 48. The mockup has no costs, so the sample shows days without a count. */
export const demoAiUsage = (mode: Mode, limits: Pick<AiUsage, 'limit_micro' | 'tell_micro'>): AiUsage => ({
  ...envelope(mode), ...limits, month: { from: `${run.date.slice(0, 7)}-01`, micro: 0, days_counted: 0 },
  days: Array.from({ length: 30 }, (_, k) => ({ date: new Date(Date.parse(run.date) - k * 86_400_000).toISOString().slice(0, 10), count: null })),
});
