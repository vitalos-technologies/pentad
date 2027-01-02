// An invented economy for the newsroom's tests and its trial, as `intel_macro` would hold it. No figure here is a real one, and none was ever published.
import type { MacroRow } from '../../../src/intel/newsroom/economy.ts';

const CPI = ['3.4', '3.3', '3.1', '3.1', '2.9', '2.7', '2.6', '2.8', '2.9', '2.7', '2.5', '2.6', '2.9'], JOBS = ['142', '168', '95', '181', '204', '133', '-12', '88', '119', '157', '126', '171', '214'], OUT_OF_WORK = ['4.1', '4.1', '4.2', '4.2', '4.3', '4.3', '4.4', '4.4', '4.5', '4.4', '4.4', '4.3', '4.2'];
const months = Array.from({ length: 13 }, (_, k) => new Date(Date.UTC(2030, 11 + k, 1)).toISOString().slice(0, 7));
const LABOR: [string, string, string, readonly string[]][] = [['us_cpi', 'US inflation', 'percent in 12 months', CPI], ['us_payrolls', 'US jobs', 'thousand jobs in a month', JOBS], ['us_unemployment', 'US unemployment', 'percent', OUT_OF_WORK]];
const row = (r: Partial<MacroRow> & Pick<MacroRow, 'series' | 'period' | 'source'>): MacroRow => ({ id: `${r.source}:${r.series}:${r.period}:${r.value ?? r.state}`, value: null, unit: null, title: r.series, state: 'out', url: `https://www.${r.source}.gov/${r.series}`, at: r.fetchedAt ?? '2031-12-01T00:00:00.000Z', fetchedAt: '2031-12-01T10:00:00.000Z', ...r });

/** Every weekday from 24 November 2031 on, as the Treasury's table has them: four yields a day. */
const YIELDS: Record<string, [number, number]> = { us_yield_3m: [3.62, -0.005], us_yield_2y: [3.71, 0.008], us_yield_10y: [4.02, 0.011], us_yield_30y: [4.55, 0.009] };
export function yieldRows(to: string): MacroRow[] {
  const out: MacroRow[] = [];
  for (let day = Date.UTC(2031, 10, 24), k = 0; day <= Date.parse(`${to}T00:00:00Z`); day += 86_400_000) {
    const date = new Date(day).toISOString().slice(0, 10);
    if (new Date(day).getUTCDay() % 6 === 0) continue;
    for (const [series, [from, by]] of Object.entries(YIELDS)) out.push(row({ series, period: date, value: (from + by * k + (k % 4 === 3 ? -0.03 : 0)).toFixed(2), unit: 'percent', source: 'treasury', at: `${date}T21:00:00.000Z`, fetchedAt: new Date(day + 86_400_000 + 7.2 * 3_600_000).toISOString() }));
    k++;
  }
  return out;
}
const due = (source: string, series: string, at: string, fetchedAt = '2031-12-01T10:00:00.000Z'): MacroRow => row({ source, series, period: at.slice(0, 10), state: 'due', at, fetchedAt, id: `${source}:${series}:${at.slice(0, 10)}:due:${fetchedAt}` });
/** What was known on 14 January 2032, when December's inflation came in, on a Wednesday. */
export const economy = (): MacroRow[] => [
  ...LABOR.flatMap(([series, title, unit, values]) => values.slice(0, 12).map((value, k) => row({ series, title, unit, value, period: months[k]!, source: 'bls' }))),
  row({ series: 'us_payrolls', title: 'US jobs', unit: 'thousand jobs in a month', value: JOBS[12]!, period: '2031-12', source: 'bls', fetchedAt: '2032-01-10T05:07:00.000Z' }), row({ series: 'us_unemployment', title: 'US unemployment', unit: 'percent', value: OUT_OF_WORK[12]!, period: '2031-12', source: 'bls', fetchedAt: '2032-01-10T05:07:00.000Z' }),
  row({ series: 'us_cpi', title: 'US inflation', unit: 'percent in 12 months', value: CPI[12]!, period: '2031-12', source: 'bls', fetchedAt: '2032-01-14T05:07:00.000Z' }),
  row({ series: 'us_gdp', title: 'GDP (Third Estimate), 2nd Quarter 2031', unit: 'percent, annual rate', value: '1.4', period: 'Q2 2031', source: 'bea', at: '2031-09-25T12:30:00.000Z', fetchedAt: '2031-11-20T10:00:00.000Z' }), row({ series: 'us_gdp', title: 'GDP (Third Estimate), 3rd Quarter 2031', unit: 'percent, annual rate', value: '2.3', period: 'Q3 2031', source: 'bea', at: '2031-12-23T13:30:00.000Z', fetchedAt: '2031-12-23T15:11:00.000Z' }),
  ...yieldRows('2032-01-13'),
  row({ series: 'fed_release', title: 'Minutes of the Board\u2019s discount rate meetings, December 8 and December 16, 2031', period: '2032-01-13', state: 'news', source: 'fed', at: '2032-01-13T19:00:00.000Z', fetchedAt: '2032-01-13T19:31:00.000Z', id: 'fed:minutes' }),
  row({ series: 'fed_release', title: 'Federal Reserve Board issues enforcement action with former employee of Example Bank', period: '2032-01-13', state: 'news', source: 'fed', at: '2032-01-13T16:00:00.000Z', fetchedAt: '2032-01-13T19:31:00.000Z', id: 'fed:one person' }),
  due('fed', 'fed_decision', '2032-01-28T19:00:00.000Z'), due('bea', 'us_gdp', '2032-01-29T13:30:00.000Z'), due('bea', 'us_pce', '2032-01-29T13:30:00.000Z'), due('bea', 'us_trade', '2032-02-04T13:30:00.000Z'),
];
export const AT = { economy: '2032-01-14T05:37:00.000Z', briefing: '2032-01-14T07:37:00.000Z', ahead: '2032-01-27T12:37:00.000Z', week: '2032-01-17T08:37:00.000Z' } as const;
/** The same world some days later: the yields go on. */
export const economyUntil = (day: string): MacroRow[] => [...economy().filter(r => r.source !== 'treasury'), ...yieldRows(day)];
