// SEC EDGAR: which company a ticker is, what it filed, and the facts in its reports (DAT-022, DAT-030 to 032, DAT-034).
import sectors from '../../../../config/sectors.json';
import concepts from '../../../../config/sec-concepts.json';
import { BadRow, clip, date, decimal, isObject, object, orNull, plain, properName, rowsOf, text, time } from './check.ts';
import type { CallOptions, Drop, ProviderClient } from './client.ts';
import type { Params } from './endpoints.ts';
import type { Batch, EventForm, Fact, Facts, FilingList } from './types.ts';

/** The forms that become news and that can bring new facts. An amendment ("10-K/A") is not one of them. */
export const FORMS = ['8-K', '10-Q', '10-K', '6-K', '20-F', '40-F'];
/** Form 8-K under each of the names SEC has for it: '8-K12B' is one filed by a company's successor, and '/A' an amended one, which can add a number. */
const EVENT = /^8-K(12B|12G3|15D5)?(\/A)?$/;
export const isEvent = (form: string): boolean => EVENT.test(form);
const HOME = /^(8-K.*|(10-K|10-Q)(\/A)?)$/, ABROAD = /^(6-K|20-F|40-F)(\/A)?$/;
/** By the forms of the last EVENT_DAYS: one 8-K is enough, also of a foreign company, and an old one says nothing of a company that files 6-K now. */
const eventFormOf = (forms: readonly unknown[]): EventForm | null => {
  const has = (kind: RegExp): boolean => forms.some(f => typeof f === 'string' && kind.test(f));
  return has(HOME) ? '8-K' : has(ABROAD) ? '6-K' : null;
};
/** '4.02,9.01'. Null when it is anything else. */
export function itemsOf(v: unknown): string | null {
  const all = typeof v === 'string' && v.length <= 200 ? v.split(',').map(x => x.trim()) : [];
  return all.length > 0 && all.every(x => /^[1-9]\.\d{2}$/.test(x)) ? [...new Set(all)].sort().join(',') : null;
}
export const REPORTS = [...concepts.forms.quarterly, ...concepts.forms.annual];
/** Reports carry years of history; the sheet compares with a year earlier, so three years are kept. */
const KEEP_DAYS = 3 * 366;
const DAY = 86_400_000;
/** How far back filings are kept: more than the longest time an event counts (ADR-024). */
export const EVENT_DAYS = 400;
/** The most that SEC's filing times were ever seen to be late: twice New York's distance from UTC. */
const LATE_MS = 10 * 3_600_000;

/** SEC writes a share class with a dash where Alpaca writes a dot: BRK-B and BRK.B. */
const secTicker = (symbol: string): string => symbol.replace('.', '-').toUpperCase();

export class SecFacts implements Facts {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  /** Each name's company id, ten digits. Null when the file could not be had. */
  async companies(symbols: readonly string[]): Promise<Map<string, string> | null> {
    const got = await this.#client.get('sec.tickers');
    if (!got.ok || !isObject(got.json)) return null;
    const ours = new Map(symbols.map(s => [secTicker(s), s]));
    const found = new Map<string, string>();
    for (const row of Object.values(got.json)) {
      if (!isObject(row) || typeof row.ticker !== 'string' || typeof row.cik_str !== 'number' || !Number.isSafeInteger(row.cik_str) || row.cik_str <= 0) continue;
      const symbol = ours.get(row.ticker.toUpperCase());
      if (symbol && !found.has(symbol)) found.set(symbol, String(row.cik_str).padStart(10, '0'));
    }
    return found;
  }

  /**
   * Where the company's own address is and its industry, from the same record. Null when it could not be had or gives no address. The
   * sector is null when there is no industry code.
   */
  async company(cik: string): Promise<{ country: string; sector: string | null } | null> {
    const got = await this.#client.get('sec.submissions', { cik });
    if (!got.ok || !isObject(got.json) || !isObject(got.json.addresses) || !isObject(got.json.addresses.business)) return null;
    const country = countryOf(got.json.addresses.business);
    return country === null ? null : { country, sector: sectorOf(got.json.sic) };
  }

  async filings(symbol: string, cik: string, options: CallOptions = {}): Promise<FilingList> {
    const none = { rows: [], files: null, eventsLost: 0, read: null, complete: false }, got = await this.#client.get('sec.submissions', { cik }, options);
    if (!got.ok) return { ...none, bad: 0 };
    const recent = isObject(got.json) && isObject(got.json.filings) ? got.json.filings.recent : null;
    if (!isObject(recent) || !Array.isArray(recent.form)) return { ...none, bad: 1 };
    const at = (name: string, k: number): unknown => { const column = recent[name]; return Array.isArray(column) ? column[k] : undefined; };
    const wanted = recent.form.flatMap((form: unknown, k) => (typeof form === 'string' && FORMS.includes(form) ? [{ form, k }] : typeof form === 'string' && isEvent(form) ? [{ form: form.endsWith('/A') ? '8-K/A' : '8-K', k }] : []));
    const read = new Set<number>(), recentDay = new Date(Date.parse(got.fetchedAt) - EVENT_DAYS * DAY).toISOString().slice(0, 10);
    const { rows, bad } = rowsOf(wanted, item => {
      const { form, k } = item as { form: string; k: number };
      // A filing without a main document has a folder all the same.
      const accession = text(at('accessionNumber', k), 20), file = at('primaryDocument', k) === '' ? '' : text(at('primaryDocument', k), 200);
      if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/^([\w.-]+(\/[\w.-]+)*)?$/.test(file) || file.includes('..')) throw new BadRow('not a filing number or a file');
      // SEC has given this time some hours late for a part of its filings (New York's distance from UTC, added once more or twice). It was
      // filed by the time we saw it, so it is never left out for that: it counts from then.
      const said = time(at('acceptanceDateTime', k));
      if (Date.parse(said) - Date.parse(got.fetchedAt) > LATE_MS) throw new BadRow('filed in the future');
      const filedAt = said > got.fetchedAt ? got.fetchedAt : said;
      const about = at('primaryDocDescription', k), period = at('reportDate', k);
      const row = {
        symbol, cik, accession, form, filedAt, period: period === '' || period === undefined ? null : date(period),
        title: (typeof about === 'string' ? clip(plain(about), 200) : '') || null,
        url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll('-', '')}/${file}`,
        items: isEvent(form) ? itemsOf(at('items', k)) : null,
      };
      if (!isEvent(form) || row.items) read.add(k); // every 8-K has a number
      return row;
    });
    // One that is plainly older than anybody asks about is no loss.
    const isOld = (k: number): boolean => (orNull(() => date(at('filingDate', k))) ?? '9999') < recentDay;
    const eventsLost = wanted.filter(({ form, k }) => isEvent(form) && !read.has(k) && !isOld(k)).length
      + recent.form.filter((form: unknown, k) => typeof form === 'string' && form.startsWith('8-K') && !isEvent(form) && !isOld(k)).length; // a kind we don't know doesn't vanish
    return { rows: rows.map(r => ({ ...r, rawId: got.rawId, fetchedAt: got.fetchedAt })), bad, complete: true, eventsLost, read: { rawId: got.rawId, fetchedAt: got.fetchedAt }, files: eventFormOf(recent.form.filter((_: unknown, k) => !isOld(k))) };
  }

  /** `failed`: the files that could not be read, each with what was asked. */
  async facts(symbol: string, cik: string, period: string): Promise<Batch<Fact> & { failed: { tag: string; params: Params; drop: Drop }[] }> {
    const all: Awaited<ReturnType<SecFacts['facts']>> = { rows: [], bad: 0, complete: true, failed: [] };
    for (const concept of concepts.facts) {
      for (const taxonomy of ['us-gaap', 'ifrs-full'] as const) {
        let found = false;
        for (const tag of concept[taxonomy]) {
          const params = { cik, taxonomy, tag }, got = await this.#client.get('sec.concept', params, { mayBeMissing: true });
          if (!got.ok) { if (got.drop.status !== 404) { all.complete = false; all.failed.push({ tag, params, drop: got.drop }); } continue; }
          const { rows, bad } = readConcept(got.json, { symbol, key: concept.key, taxonomy, tag }, concept.unit, period, got.fetchedAt.slice(0, 10));
          all.bad += bad;
          // The first tag with a figure for this period wins. One the company stopped using has only old ones.
          if (!rows.some(r => r.periodEnd === period)) continue;
          for (const row of rows) all.rows.push({ ...row, rawId: got.rawId, fetchedAt: got.fetchedAt });
          found = true;
          break;
        }
        if (found) break;
      }
    }
    return all;
  }
}

const US = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' '));
/** "US", or the country or province in SEC's own words. SEC has its own code for each place abroad; a US state has the one the post uses.
 * Many foreign companies have the country in a newer field, and then the older two are empty; where those are filled, the newer one is empty. */
function countryOf(address: Record<string, unknown>): string | null {
  const { stateOrCountry: code, stateOrCountryDescription: words, country } = address;
  if (typeof code === 'string' && US.has(code)) return 'US';
  const name = [words, country].map(w => (typeof w === 'string' && w.trim() ? properName(w) : null)).find(w => w !== null) ?? null;
  return name && /^united states/i.test(name) ? 'US' : name;
}
/** By the four digits of its industry code. Null when that is no code. */
export function sectorOf(sic: unknown): string | null {
  const code = typeof sic === 'string' && /^\d{3,4}$/.test(sic) ? Number(sic) : null;
  return code === null ? null : Object.entries(sectors.sectors).find(([, ranges]) => ranges.some(([from, to]) => code >= from! && code <= to!))?.[0] ?? 'Other';
}

/** The unit as SEC names it, in the company's own currency: a foreign filer may report in euros. Dollars when there are both. */
function unitOf(units: Record<string, unknown>, wanted: string): string | null {
  if (wanted in units) return wanted;
  if (!wanted.startsWith('USD')) return null;
  const rest = wanted.slice(3);
  return Object.keys(units).filter(u => /^[A-Z]{3}$/.test(u.slice(0, 3)) && u.slice(3) === rest).sort()[0] ?? null;
}

function readConcept(json: unknown, about: Pick<Fact, 'symbol' | 'key' | 'taxonomy' | 'tag'>, wanted: string, period: string, today: string): { rows: Fact[]; bad: number } {
  if (!isObject(json) || !isObject(json.units)) return { rows: [], bad: 1 };
  const unit = unitOf(json.units, wanted);
  const items = unit === null ? undefined : json.units[unit];
  // Figures only in a unit we do not use: left out, and counted (DAT-007).
  if (unit === null || !Array.isArray(items)) return { rows: [], bad: Object.keys(json.units).length ? 1 : 0 };
  const { rows, bad } = rowsOf(items, item => {
    const f = object(item);
    const periodStart = f.start === undefined ? null : date(f.start), periodEnd = date(f.end);
    if (periodStart !== null && periodStart > periodEnd) throw new BadRow('ends before it starts');
    const filedAt = date(f.filed);
    if (filedAt > today || filedAt < periodEnd) throw new BadRow('filed in the future, or before the period was over');
    const words = (v: unknown): string | null => (typeof v === 'string' && v ? text(v, 25) : null);
    return { ...about, unit, value: decimal(f.val), periodStart, periodEnd, fiscalPeriod: words(f.fp), form: words(f.form), filedAt, accession: words(f.accn) };
  });
  const from = Date.parse(period) - KEEP_DAYS * DAY;
  return { rows: rows.filter(r => Date.parse(r.periodEnd) >= from && r.periodEnd <= period), bad };
}
