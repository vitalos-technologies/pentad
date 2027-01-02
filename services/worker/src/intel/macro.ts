// The economy and the coin market's mood: what is out, what it was, and which days are ahead (docs/36-intelligence.md section 1). Every office is a job of its own.
import calendar from '../../../../config/economic-events.json';
import type { Drop } from '../providers/client.ts';
import { BLS, Macro } from '../providers/macro.ts';
import { fromLondon, fromNewYork } from '../providers/zones.ts';
import { releasesAhead } from '../storage/company.ts';
import { addDays, addMacro, addMoods, type MacroRow } from '../storage/intel.ts';
import { Failed, answered, type Job, type Result, type Work } from './job.ts';
import { newYorksNight, threeADay } from './slots.ts';

const DAY = 86_400_000;
/** Kept of what a source gives of the past: enough for "the one before", and a month of days. */
const BACK_DAYS = 45, MONTHS = 13;
const newest = (all: readonly { at: string }[], now: string): string | null => all.map(r => r.at).filter(at => at <= now).sort().at(-1) ?? null;
const titleOf = (key: string): string => [...calendar.releases, ...calendar.fixed].find(r => r.key === key)?.title ?? 'US trade';

const YIELD_TITLES: Record<string, string> = { us_yield_3m: 'US Treasury yield, 3 months', us_yield_2y: 'US Treasury yield, 2 years', us_yield_10y: 'US Treasury yield, 10 years', us_yield_30y: 'US Treasury yield, 30 years' };
const LABOR_TITLES: Record<keyof typeof BLS, string> = { us_cpi: 'US inflation', us_payrolls: 'US jobs', us_unemployment: 'US unemployment' };
/** The releases of the Bureau of Economic Analysis that move markets, by its own names. Only growth has a figure of its own in the feed that says what it is. */
const ECONOMY: Record<string, { series: string; unit: string | null }> = {
  'GDP': { series: 'us_gdp', unit: 'percent, annual rate' }, 'Personal Income and Outlays': { series: 'us_pce', unit: null }, 'U.S. International Trade in Goods and Services': { series: 'us_trade', unit: null },
};

/** Said with "200", so it is the BLS's own allowance and not the one we keep. */
const isTheirLimit = ({ reason, status }: Drop): boolean => reason === 'allowance' && status === 200;
const BLS_IS_FULL = "the BLS answers no more today: its daily threshold for the address we share is reached";

const badNote = (bad: number): string | null => (bad ? `${bad} rows could not be read` : null);
/** Each office always has something of the past to tell. An answer without any of it is a page that says something else. */
const read = <T extends { rows: readonly unknown[] }>(got: T): T => { if (!got.rows.length) throw new Failed('an answer with nothing in it'); return got; };
const one = (source: string, work: (m: Macro, w: Work, now: string) => Promise<Result>, slots = threeADay): Job =>
  ({ source, slots, most: 1, work: (w, slot) => w.step(slot, () => work(new Macro(w.client()), w, new Date(w.now()).toISOString())) });

export const macroJobs: readonly Job[] = [
  one('fear_greed', async (m, { env }) => {
    const { rows, bad, fetchedAt } = read(answered(await m.fearAndGreed(31))), last = rows[0];
    return { items: rows.length, kept: await addMoods(env.DB, 'fear_greed', rows, fetchedAt), bytes: 0, newestAt: last ? `${last.day}T00:00:00.000Z` : null, note: badNote(bad) };
  }),
  one('treasury', async (m, { env }, now) => {
    // In the first days of a year its own table is still empty.
    const { rows, bad, fetchedAt } = read(answered(await m.yields(new Date(Date.parse(now) - 5 * DAY).toISOString().slice(0, 4)))), since = new Date(Date.parse(now) - BACK_DAYS * DAY).toISOString().slice(0, 10);
    const all = rows.filter(r => r.period >= since).map((r): MacroRow => ({ ...r, title: YIELD_TITLES[r.series]!, state: 'out', source: 'treasury', url: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve', at: fromNewYork(r.period, '16:00') }));
    return { items: all.length, kept: await addMacro(env.DB, all, fetchedAt), bytes: 0, newestAt: newest(all, now), note: badNote(bad) };
  }),
  one('fed', async (m, { env }, now) => {
    const { rows, bad, fetchedAt } = read(answered(await m.fedReleases())), all = rows.map((r): MacroRow => ({ ...r, series: 'fed_release', period: r.at.slice(0, 10), value: null, unit: null, state: 'news', source: 'fed' }));
    const days = calendar.fixed.flatMap(f => f.dates.map(date => ({ series: f.key, period: date, title: f.title, url: f.source, at: fromNewYork(date, f.time_new_york) }))).filter(d => d.at > now);
    return { items: rows.length, kept: await addMacro(env.DB, all, fetchedAt) + await addDays(env.DB, 'fed', days, fetchedAt), bytes: 0, newestAt: newest(rows, now), note: badNote(bad) };
  }),
  // The BLS gives no time with a figure, so it counts from when we had it. Without a key it counts the questions of an address, ours is shared with
  // strangers, and its day begins at midnight in New York: then is the time to ask.
  one('bls', async (m, { env }) => {
    const all: MacroRow[] = [], empty: string[] = [], total = { items: 0, bad: 0, at: '' };
    for (const series of Object.keys(BLS) as (keyof typeof BLS)[]) {
      const got = await m.laborFigures(series);
      if (!got.ok && isTheirLimit(got.drop)) throw new Failed(BLS_IS_FULL, got.drop);
      const { rows, bad, fetchedAt } = answered(got);
      total.items += rows.length; total.bad += bad; total.at = fetchedAt;
      if (!rows.length) empty.push(series);
      all.push(...rows.slice(0, MONTHS).map((r): MacroRow => ({ ...r, title: LABOR_TITLES[series], state: 'out', source: 'bls', url: `https://data.bls.gov/timeseries/${BLS[series].id}`, at: fetchedAt })));
    }
    read({ rows: all });
    return { items: total.items, kept: await addMacro(env.DB, all, total.at), bytes: 0, newestAt: null, note: empty.length ? `nothing came for ${empty.join(' and ')}` : badNote(total.bad) };
  }, newYorksNight),
  one('bea', async (m, { env }, now) => {
    const { rows, bad, fetchedAt } = read(answered(await m.economicReleases())), known = rows.flatMap(r => { const of = ECONOMY[r.name]; return of ? [{ ...r, ...of }] : []; }).sort((a, b) => (a.at < b.at ? 1 : -1));
    const since = new Date(Date.parse(now) - 100 * DAY).toISOString(), out = known.filter(r => r.at >= since && r.at <= now).map((r): MacroRow => ({ series: r.series, period: r.period ?? r.at.slice(0, 10), value: r.unit && r.change, unit: r.unit && r.change ? r.unit : null, title: r.title, state: 'out', source: 'bea', url: r.url, at: r.at }));
    // The newest release of each kind names the day of the next one.
    const days = Object.values(ECONOMY).flatMap(({ series }) => { const next = known.find(r => r.series === series)?.next; return next && next > now ? [{ series, period: next.slice(0, 10), title: titleOf(series), url: 'https://www.bea.gov/news/schedule', at: next }] : []; });
    return { items: rows.length, kept: await addMacro(env.DB, out, fetchedAt) + await addDays(env.DB, 'bea', days, fetchedAt), bytes: 0, newestAt: newest(known, now), note: badNote(bad) };
  }),
  // The days the evening run had from FRED, of the releases whose office gives us none. No call is made for them.
  { source: 'fred', slots: threeADay, most: 1, work: ({ env, now, step }, slot) => step(slot, async () => {
    const at = new Date(now()).toISOString(), ahead = (await releasesAhead(env.DB, at.slice(0, 10))).filter(r => r.key === 'us_cpi' || r.key === 'us_jobs');
    const days = ahead.map(r => ({ series: r.key, period: r.date, title: titleOf(r.key), url: `https://fred.stlouisfed.org/release?rid=${calendar.releases.find(c => c.key === r.key)!.fred_release_id}`, at: r.clock ? fromLondon(r.date, r.clock) : `${r.date}T12:00:00.000Z` })).filter(d => d.at > at);
    return { items: days.length, kept: days.length ? await addDays(env.DB, 'fred', days, at) : 0, bytes: 0, newestAt: ahead.map(r => r.fetchedAt).sort().at(-1) ?? null, note: days.length ? null : 'no days are stored yet' };
  }) },
];
