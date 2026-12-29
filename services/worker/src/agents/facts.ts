// Company facts to sheet items (docs/40-data-spec.md section 5). A derived figure needs two facts with matching periods
// and units; anything that does not match is left off, never estimated.
import { ONE, parseDecimal } from '@pentad/core/decimal';
import type { FactItem } from './sheet.ts';
import { amount, percent, perShare, quantity } from './values.ts';

export interface FactRow {
  fact_key: string;
  unit: string;
  value: string;
  period_start: string | null;
  period_end: string;
  form: string | null;
  filed_at: string;
  fetched_at: string;
}
export interface FactConfig { facts: { key: string; label: string }[]; derived: { key: string; label: string }[] }

/** Older than this, a fact says more about a dropped tag than about the company. */
const MAX_AGE_DAYS = 730;
const DAY = 86_400_000;
const days = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 10;

const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
export const longDate = (iso: string): string => DATE.format(new Date(iso));

const lengthOf = (r: FactRow): number => (r.period_start === null ? 0 : days(r.period_start, r.period_end) + 1);
function span(r: FactRow): string {
  const months = Math.round(lengthOf(r) / 30.4);
  return months === 0 ? 'at' : months === 3 ? 'quarter to' : months === 12 ? 'year to' : `${months} months to`;
}
const period = (r: FactRow): string => `${span(r)} ${longDate(r.period_end)}`;
const filing = (r: FactRow): string => `${r.form ?? 'filing'}, filed ${r.filed_at.slice(0, 10)}`;
const units = (r: FactRow): bigint => parseDecimal(r.value, 'round');

function readable(value: string): boolean {
  try { parseDecimal(value, 'round'); return true; } catch { return false; }
}
/** The one row there is, or none when two of them disagree: nothing is chosen between two figures. */
const agreed = (rows: readonly FactRow[]): FactRow | undefined => (new Set(rows.map(units)).size === 1 ? rows[0] : undefined);

/** `rows` are one company's, already limited to what was known at `asOf`. Returned without ids. */
export function factItems(rows: readonly FactRow[], config: FactConfig, asOf: string): Omit<FactItem, 'id'>[] {
  // The newest word on each fact and period: a restatement replaces what was filed before it.
  const newest = new Map<string, FactRow>();
  const order = (r: FactRow): string => `${r.filed_at.slice(0, 10)} ${new Date(r.fetched_at).toISOString()}`;
  for (const r of rows) {
    if (!readable(r.value)) continue; // only this fact is left off
    if (days(r.period_end, asOf) > MAX_AGE_DAYS + 366 || r.period_end > asOf.slice(0, 10)) continue;
    const key = [r.fact_key, r.unit, r.period_start, r.period_end].join('|');
    const seen = newest.get(key);
    if (!seen || order(r) >= order(seen)) newest.set(key, r);
  }
  const all = [...newest.values()];
  /** The latest period, and the shortest one when several end together: a quarter before the year to date. */
  const latest = (key: string): FactRow | undefined => {
    const [first, ...others] = all.filter(r => r.fact_key === key && days(r.period_end, asOf) <= MAX_AGE_DAYS && (r.period_start === null || lengthOf(r) >= 80))
      .sort((a, b) => (a.period_end !== b.period_end ? (a.period_end < b.period_end ? 1 : -1) : lengthOf(a) - lengthOf(b) || (a.unit < b.unit ? -1 : 1)));
    return first && agreed([first, ...others.filter(r => r.unit === first.unit && r.period_end === first.period_end && near(lengthOf(r), lengthOf(first)))]);
  };
  const same = (key: string, as: FactRow): FactRow | undefined =>
    all.find(r => r.fact_key === key && r.unit === as.unit && r.period_end === as.period_end && r.period_start === as.period_start);

  const items: Omit<FactItem, 'id'>[] = [];
  const add = (fact: string, label: string, value: string, a: FactRow, b?: FactRow): void => {
    const sources = [...new Set([filing(a), ...(b ? [filing(b)] : [])])];
    const periods = [...new Set([period(a), ...(b ? [period(b)] : [])])];
    items.push({ kind: 'metric', fact, label, value, period: periods.join(' against '), source: `SEC ${sources.join(' and ')}`, date: a.filed_at.slice(0, 10) });
  };

  for (const { key, label } of config.derived) {
    if (key === 'revenue_yoy') {
      const now = latest('revenue');
      const before = now && agreed(all.filter(r => r.fact_key === 'revenue' && r.unit === now.unit && near(days(r.period_end, now.period_end), 365) && near(lengthOf(r), lengthOf(now))));
      if (!now || !before || units(before) <= 0n) continue;
      const quarter = near(lengthOf(now), 91);
      add(key, quarter ? label : label.replace('latest quarter', 'latest period'), percent(units(now) - units(before), units(before), true), now, before);
    } else if (key === 'gross_margin' || key === 'operating_margin') {
      const profit = latest(key === 'gross_margin' ? 'gross_profit' : 'operating_income');
      const revenue = profit && same('revenue', profit);
      if (revenue && units(revenue) > 0n) add(key, label, percent(units(profit), units(revenue), false), profit, revenue);
    } else if (key === 'free_cash_flow' || key === 'net_cash') {
      const [plus, minus] = key === 'net_cash' ? ['cash', 'debt'] : ['operating_cash_flow', 'capex'];
      const a = latest(plus);
      const b = a && same(minus, a);
      if (b) add(key, label, amount(units(a) - units(b), a.unit), a, b);
    } else {
      throw new Error(`no rule for the derived fact ${key}`);
    }
  }
  for (const { key, label } of config.facts) {
    const r = latest(key);
    if (!r) continue;
    const [currency, per] = r.unit.split('/');
    add(key, label, r.unit === 'shares' ? quantity(units(r)) : per ? perShare(units(r), currency) : amount(units(r), currency), r);
  }
  return items;
}

/** "$2.10 against an estimate of $2.02 (+4%)", and which way. Null when either figure is missing or unreadable. */
export function surprise(actual: string | null, estimate: string | null): { fact: 'eps_beat' | 'eps_miss' | 'eps_met'; value: string } | null {
  if (actual === null || estimate === null) return null;
  if (!readable(actual) || !readable(estimate)) return null;
  const a = parseDecimal(actual, 'round'), e = parseDecimal(estimate, 'round');
  const size = e < 0n ? -e : e;
  // Against a tiny estimate a percentage means nothing.
  return { fact: a > e ? 'eps_beat' : a < e ? 'eps_miss' : 'eps_met', value: `${perShare(a)} against an estimate of ${perShare(e)}${size * 20n >= ONE ? ` (${percent(a - e, size, true)})` : ''}` };
}
