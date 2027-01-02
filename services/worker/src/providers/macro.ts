// The economy and the mood of the market, from the pages of the offices that publish them (docs/36-intelligence.md section 1). Each question is one call, and
// what can't be read is a drop or a count, never a zero.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { BadRow, clip, date, decimal, isObject, link, list, object, orNull, plain, rowsOf, text } from './check.ts';
import type { Got, ProviderClient } from './client.ts';
import { fromNewYork, newYorkClock } from './zones.ts';

export interface Mood { day: string; value: number; label: string }
export interface Figure { series: string; period: string; value: string; unit: string }
export interface Release { title: string; url: string; at: string }
/** `change`: the per cent the office gives beside the release. `next`: when its next one comes, when it names a day; at the same hour. */
export interface OutRelease extends Release { name: string; period: string | null; change: string | null; next: string | null }
export type Rows<T> = Got<{ rows: T[]; bad: number }>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Wed, 23 Dec 2026 08:30:00 EST", as RSS has it. */
function rssTime(v: string | null): string {
  const m = /^(?:\w{3}, )?(\d{1,2}) (\w{3}) (\d{4}) (\d\d):(\d\d):\d\d (GMT|EST|EDT|[+-]0000)$/.exec(v ?? ''), month = m ? MONTHS.indexOf(m[2]!) + 1 : 0;
  if (!m || !month) throw new BadRow('not a time');
  const day = date(`${m[3]!}-${String(month).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`), clock = `${m[4]!}:${m[5]!}`;
  return /^E/.test(m[6]!) ? fromNewYork(day, clock) : new Date(`${day}T${clock}:00Z`).toISOString();
}
/** "January 28, 2027". Anything else ("Fall 2027") is no day. */
function longDay(v: string | null): string | null {
  const m = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/.exec(v ?? ''), month = m ? MONTHS.indexOf(m[1]!.slice(0, 3)) + 1 : 0;
  return m && month ? orNull(() => date(`${m[3]!}-${String(month).padStart(2, '0')}-${m[2]!.padStart(2, '0')}`)) : null;
}
const tag = (xml: string, name: string): string | null => {
  const inside = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml)?.[1];
  return inside === undefined ? null : plain(inside.replace(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/, '$1')) || null;
};
const itemsIn = (xml: string): string[] => [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)].map(m => m[1]!);

/** The series asked for at the Bureau of Labor Statistics, and what is made of each: the change that its own release leads with. */
export const BLS = {
  us_cpi: { id: 'CUUR0000SA0', unit: 'percent in 12 months', months: 12, as: 'percent' },
  us_payrolls: { id: 'CES0000000001', unit: 'thousand jobs in a month', months: 1, as: 'difference' },
  us_unemployment: { id: 'LNS14000000', unit: 'percent', months: 0, as: 'level' },
} as const;
/** The Treasury's columns that are kept. */
const YIELDS = { us_yield_3m: '3 Mo', us_yield_2y: '2 Yr', us_yield_10y: '10 Yr', us_yield_30y: '30 Yr' } as const;

export class Macro {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  /** alternative.me's Fear and Greed of the coin market, newest first. */
  async fearAndGreed(days: number): Promise<Rows<Mood>> {
    const got = await this.#client.get('alternative.fear_greed', { limit: String(days) });
    return got.ok ? { ...got, ...rowsOf(isObject(got.json) && Array.isArray(got.json.data) ? got.json.data : [null], item => {
      const m = object(item), seconds = Number(m.timestamp), value = Number(m.value);
      if (!Number.isSafeInteger(seconds) || seconds <= 0 || typeof m.value !== 'string' || !/^\d{1,3}$/.test(m.value) || value > 100) throw new BadRow('not a value of a day');
      return { day: new Date(seconds * 1000).toISOString().slice(0, 10), value, label: text(m.value_classification, 40) };
    }) } : got;
  }

  /** The Treasury's par yields of one year, newest day first, from its table. */
  async yields(year: string): Promise<Rows<Figure>> {
    const got = await this.#client.text('treasury.yields', { year, type: 'daily_treasury_yield_curve', field_tdr_date_value: year, page: '', _format: 'csv' });
    if (!got.ok) return got;
    const [head = '', ...lines] = got.text.split(/\r?\n/).filter(Boolean), names = head.split(',').map(n => n.replaceAll('"', ''));
    if (names[0] !== 'Date' || Object.values(YIELDS).some(n => !names.includes(n))) return { ...got, rows: [], bad: 1 };
    const { rows, bad } = rowsOf(lines, item => {
      const cells = (item as string).split(','), m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(cells[0]!), period = date(m && `${m[3]!}-${m[1]!}-${m[2]!}`);
      // A column can be empty on a day; the others still count.
      return Object.entries(YIELDS).flatMap(([series, name]) => { const cell = cells[names.indexOf(name)]; return cell ? [{ series, period, value: decimal(cell), unit: 'percent' }] : []; });
    });
    return { ...got, rows: rows.flat(), bad };
  }

  async fedReleases(): Promise<Rows<Release>> {
    const got = await this.#client.text('fed.releases');
    return got.ok ? { ...got, ...rowsOf(itemsIn(got.text), item => { const x = item as string; return { title: clip(text(tag(x, 'title'), 5000), 200), url: link(tag(x, 'link')), at: rssTime(tag(x, 'pubDate')) }; }) } : got;
  }

  /** One series, newest month first. An answer that says it wasn't worked on is no answer: the BLS sends it with "200". */
  async laborFigures(series: keyof typeof BLS): Promise<Rows<Figure>> {
    const { id, unit, months, as } = BLS[series], got = await this.#client.get('bls.series', { series: id });
    if (!got.ok) return got;
    const j = got.json, results = isObject(j) && j.status === 'REQUEST_SUCCEEDED' && isObject(j.Results) && Array.isArray(j.Results.series) ? (j.Results.series[0] as unknown) : undefined;
    if (!isObject(results) || results.seriesID !== id) {
      const isFull = isObject(j) && /daily threshold/i.test(JSON.stringify(j.message));
      return { ok: false, drop: { provider: 'bls', endpoint: 'bls.series', reason: isFull ? 'allowance' : 'refused', status: 200, tries: 1 } };
    }
    const { rows, bad } = rowsOf(list(results.data).filter(m => isObject(m) && typeof m.period === 'string' && /^M(0\d|1[0-2])$/.test(m.period)), item => {
      const m = object(item);
      return { period: date(`${String(m.year)}-${String(m.period).slice(1)}-01`).slice(0, 7), value: decimal(m.value) };
    });
    const by = new Map(rows.map(r => [r.period, parseDecimal(r.value)])), before = (period: string): string => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)) - 1 - months, 1)).toISOString().slice(0, 7);
    return { ...got, bad, rows: rows.flatMap(({ period }): Figure[] => {
      const now = by.get(period)!, then = by.get(before(period));
      if (as === 'level') return [{ series, period, unit, value: formatDecimal(now) }];
      // A month that was never published has no change, and neither has the one a year after it.
      if (then === undefined || then <= 0n) return [];
      return [{ series, period, unit, value: as === 'difference' ? formatDecimal(now - then) : tenths((now - then) * 1000n, then) }];
    }) };
  }

  async economicReleases(): Promise<Rows<OutRelease>> {
    const got = await this.#client.text('bea.releases');
    return got.ok ? { ...got, ...rowsOf([...got.text.matchAll(/<item(?:\s+name="([^"]*)")?[^>]*>([\s\S]*?)<\/item>/g)], item => {
      const [, name, x = ''] = item as RegExpMatchArray, current = /<current>([\s\S]*?)<\/current>/.exec(x)?.[1] ?? '', change = tag(current, 'percentChange')?.replace(/^\+|%$/g, '');
      const at = rssTime(tag(x, 'pubDate')), next = longDay(tag(x, 'NextReleaseDate'));
      return { name: plain(name ?? ''), title: clip(text(tag(x, 'title'), 5000), 200), url: link(tag(x, 'link')), at, next: next && next > at.slice(0, 10) ? fromNewYork(next, newYorkClock(Date.parse(at)).slice(11, 16)) : null, period: tag(current, 'infoDate'), change: change ? orNull(() => decimal(change)) : null };
    }) } : got;
  }
}

/** a / b, a being a thousand times too large, rounded half away from zero to one decimal: "2.7". */
function tenths(a: bigint, b: bigint): string {
  const n = (a < 0n ? -1n : 1n) * (((a < 0n ? -a : a) * 2n + b) / (b * 2n));
  return formatDecimal(n * 100_000_000n);
}
