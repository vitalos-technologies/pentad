// The economy's own offices by themselves (INT-084): each figure's line of our code's, with what it was before, and the releases of the Federal Reserve by their own titles. Out of stored rows that were known by then. Pure.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { cleanText } from '../../agents/clean.ts';
import { KEPT_OUT, NO_STOCKS, keptOut, type KeptOut } from './held.ts';
import { inWords } from './words.ts';

/** A row of `intel_macro`. */
export interface MacroRow { id: string; series: string; period: string; value: string | null; unit: string | null; title: string; state: string; source: string; url: string; at: string; fetchedAt: string }
/** What a figure is of. */
export type Measure = 'inflation' | 'jobs' | 'unemployment' | 'growth';
export interface Point { when: string; value: bigint; text: string; row: MacroRow }
export type Cadence = 'month' | 'quarter' | 'day';
export interface Kept<Of extends string = Measure> { of: Of; name: string; cadence: Cadence; dp: number }
export interface Series<Of extends string = Measure> extends Kept<Of> { series: string; points: Point[] }

const DAY = 86_400_000, HOUR = 3_600_000;
export const SERIES: Record<string, Kept> = {
  us_cpi: { of: 'inflation', name: 'US inflation', cadence: 'month', dp: 1 }, us_payrolls: { of: 'jobs', name: 'New US jobs', cadence: 'month', dp: 0 }, us_unemployment: { of: 'unemployment', name: 'US unemployment', cadence: 'month', dp: 1 }, us_gdp: { of: 'growth', name: 'US growth', cadence: 'quarter', dp: 1 },
};
export const OFFICES: Record<string, string> = { bls: 'Bureau of Labor Statistics', bea: 'Bureau of Economic Analysis', treasury: 'US Treasury', fed: 'Federal Reserve' };
/** The figures of a day. Jobs and unemployment come out of one release. */
export const FIGURES = [['us_cpi', ['us_cpi'], 90], ['us_jobs', ['us_payrolls', 'us_unemployment'], 90], ['us_gdp', ['us_gdp'], 80]] as const;


export const clean = (v: bigint): bigint => (v < 0n ? -v : v);
export const fixed = (v: bigint, dp: number): string => { const [whole, part = ''] = formatDecimal(clean(v)).split('.') as [string, string?]; return dp === 0 ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : `${whole}.${part.padEnd(dp, '0')}`; };
export const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
/** "Q3 2026" as the office writes it, "2026-12" or a day; anything else is no time we can tell. */
export const whenOf = (period: string): string | null => { const q = /^Q([1-4]) (\d{4})$/.exec(period); return q ? `${q[2]!}-Q${q[1]!}` : /^\d{4}-\d\d(?:-\d\d)?$/.test(period) ? period : null; };
export const shift = (when: string, by: number, of: 'month' | 'quarter'): string => {
  const [y, m] = when.split('-') as [string, string], n = of === 'quarter' ? Number(y) * 4 + Number(m.slice(1)) - 1 + by : Number(y) * 12 + Number(m) - 1 + by;
  return of === 'quarter' ? `${Math.floor(n / 4)}-Q${(n % 4) + 1}` : `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
};
/** A stored figure as it is written, or null for one that can't be read. Jobs are stored in thousands. */
export function figureOf(r: Pick<MacroRow, 'series' | 'value'>, kept: Record<string, Kept<string>> = SERIES): { value: bigint; text: string } | null {
  const s = kept[r.series];
  if (!s || r.value === null) return null;
  try { const value = parseDecimal(r.value) * (s.of === 'jobs' ? 1000n : 1n); return { value, text: s.of === 'jobs' ? `${fixed(value, 0)} jobs` : `${fixed(value, s.dp)}%` }; } catch { return null; }
}
/** Which estimate of a quarter a release is, by the office's own title. Null: it doesn't say so in a way we know. */
export const estimateOf = (title: string): 1 | 2 | 3 | null => { const m = /\((advance|initial|first|updated|second|third) estimate\)/i.exec(title); return m ? (/^t/i.test(m[1]!) ? 3 : /^[us]/i.test(m[1]!) ? 2 : 1) : null; };
/** Every figure as it was known at `asOf`: of two rows for one period the later one counts. */
export function seriesOf<Of extends string = Measure>(rows: readonly MacroRow[], asOf: string, kept: Record<string, Kept<Of>> = SERIES as unknown as Record<string, Kept<Of>>): Map<string, Series<Of>> {
  const newest = new Map<string, MacroRow>();
  for (const r of rows) {
    if (r.state !== 'out' || r.value === null || !kept[r.series] || r.fetchedAt > asOf || whenOf(r.period) === null) continue;
    const k = `${r.series}|${r.period}`, seen = newest.get(k);
    if (!seen || r.fetchedAt > seen.fetchedAt) newest.set(k, r);
  }
  const out = new Map<string, Series<Of>>();
  for (const r of newest.values()) {
    const s = kept[r.series]!, got = figureOf(r, kept);
    if (got === null) continue;
    const own = out.get(r.series) ?? { ...s, series: r.series, points: [] };
    own.points.push({ when: whenOf(r.period)!, ...got, row: r });
    out.set(r.series, own);
  }
  for (const s of out.values()) s.points.sort((a, b) => (a.when < b.when ? -1 : 1));
  return out;
}

export const agoPoint = (s: Series<string>, back: number): Point | undefined => (s.cadence === 'day' ? undefined : s.points.find(p => p.when === shift(s.points.at(-1)!.when, -back, s.cadence as 'month' | 'quarter')));
export const signedText = (p: Point): string => `${p.value < 0n ? '\u2212' : ''}${p.text}`;

/** An office's newest figure, or a release of the Federal Reserve by its own title. `subject`: what it is known by, however often it is changed. */
export interface Told { subject: string; source: string; url: string; title: string; at: string; weight: number }
const told = (s: Series): string => {
  const now = s.points.at(-1)!, was = agoPoint(s, 1), bare = (p: Point): string => signedText(p).replace(/ jobs$/, ''), which = s.of === 'growth' ? ` (${/\((\w+ estimate)\)/i.exec(now.row.title)?.[1]?.toLowerCase() ?? 'an estimate'})` : '';
  return `${s.of === 'growth' ? 'US growth, annual rate' : s.name}: ${bare(now)} in ${inWords(now.when)}${which}${was ? `, ${bare(was)} the ${s.cadence} before` : ''}`;
};
/** What these offices published in the last `days`. The newest version of a figure alone is told, so one that its office changes is right here at once. `untitled`: releases whose title may point at a person. `kept`: how many speak to a writer. */
export function economyTold(rows: readonly MacroRow[], asOf: string, days: number): { told: Told[]; untitled: Told[]; kept: number } {
  const known = rows.filter(r => r.fetchedAt <= asOf && r.source in OFFICES), all = seriesOf(known, asOf), since = Date.parse(asOf) - days * DAY, out: Told[] = [];
  for (const [subject, keys, weight] of FIGURES) {
    const own = keys.flatMap(k => all.get(k) ?? []), row = own[0]?.points.at(-1)?.row;
    if (!row || !known.some(x => x.series === row.series && x.state === 'out' && Date.parse(row.fetchedAt) - Date.parse(x.fetchedAt) > HOUR)) continue;
    // When it was first seen: a figure that its office only changes is no new one. Another estimate of a quarter is, and has a title of its own.
    const at = known.filter(x => x.series === row.series && x.period === row.period && x.title === row.title && x.state === 'out').reduce((a, x) => (x.fetchedAt < a ? x.fetchedAt : a), row.fetchedAt);
    if (Date.parse(at) >= since) out.push({ subject, source: row.source, url: row.url, title: own.map(told).join('. '), at, weight });
  }
  // These titles are sentences, so a name in one is a name. What the Federal Reserve does about one bank is news of that bank.
  const releases = known.filter(r => r.series === 'fed_release' && r.state === 'news' && Date.parse(r.at) >= since), of = (why: KeptOut | null): Told[] => releases.filter(r => keptOut(r.title, [r.title], NO_STOCKS, true) === why).map(r => ({ subject: r.id, source: r.source, url: r.url, title: cleanText(r.title, 200), at: r.at, weight: /\bFOMC\b|Open Market Committee/.test(r.title) ? 90 : 60 }));
  return { told: [...out, ...of(null)], untitled: of(KEPT_OUT[1]), kept: of(KEPT_OUT[0]).length };
}
