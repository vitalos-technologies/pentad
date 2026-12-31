// What companies and their insiders told the SEC: Form 4 line by line, and of an 8-K or a 6-K its event and its text (docs/36-intelligence.md sections 1 and 4).
import words from '../../../../config/filing-items.json';
import table from '../../../../config/intel-events.json';
import { events, insiders, sec as limits } from '../../../../config/intelligence.json';
import type { EventType } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { BadRow, clip } from '../providers/check.ts';
import { Edgar, type Found, type Submission } from '../providers/edgar.ts';
import { ENGINE_SEC } from '../providers/endpoints.ts';
import { readOwnership } from '../providers/ownership.ts';
import { pageText } from '../providers/page.ts';
import { companyIds, eventsStored } from '../storage/company.ts';
import { addCompanyEvents, addInsiders, type CompanyEvent } from '../storage/intel.ts';
import { gzip } from '../storage/payload.ts';
import { callsToAny, usageOf } from '../storage/raw.ts';
import { openMembers } from '../storage/universe.ts';
import { london } from '../run/schedule.ts';
import { Failed, Later, answered, said, type Job, type Result, type Work } from './job.ts';
import { isQuiet, quietEnds, secSlots } from './slots.ts';

const DAY = 86_400_000;
const LISTS = 25, FILINGS = 10;
/** Calls that are left alone while days of long ago are read: what is new today needs about this many. */
const FOR_TODAY = 250;
/** Days up to so many back are news; the others are read once, for what came before the engine did. */
const NEWS_DAYS = 7;
/** The text that is kept of a filing's own page and of its press release. Characters. */
const PAGE = 8_000, RELEASE = 16_000;
const before = (day: string, n: number): string => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);

/** Which names a company has with us, by its id at the SEC. */
type Companies = Map<string, string[]>;
async function companies(db: D1Database): Promise<Companies> {
  const by: Companies = new Map(), ids = await companyIds(db, (await openMembers(db)).map(m => m.symbol).filter(s => !s.includes('/')));
  for (const [symbol, cik] of ids) by.set(cik.padStart(10, '0'), [...(by.get(cik.padStart(10, '0')) ?? []), symbol]);
  return by;
}

/** The highest number of calls to the SEC today, by anybody, up to which the engine may go on. */
const limitAt = (now: number): number => (now >= quietEnds(now) ? limits.after_evening : limits.before_evening);
/** How many calls the engine may still make today: the day is shared, and the evening run comes first (docs/60-capacity-and-budgets.md). */
export async function roomAt(db: D1Database, now: number): Promise<number> {
  if (isQuiet(now)) return 0;
  const [own, all] = await Promise.all([callsToAny(db, 'sec', ENGINE_SEC, now), usageOf(db, 'sec', now)]);
  return Math.max(0, Math.min(limits.own_per_day - own, limitAt(now) - all.today));
}

/** The mark that a filing was read, and what was made of it. */
export const filingKey = (accession: string): string => `intel/filings/${accession}.json.gz`;
async function unread(bucket: R2Bucket, found: readonly Found[]): Promise<Found[]> {
  const left: Found[] = [];
  for (let k = 0; k < found.length; k += 5) {
    const some = found.slice(k, k + 5), marks = await Promise.all(some.map(f => bucket.head(filingKey(f.accession))));
    left.push(...some.filter((_, n) => !marks[n]));
  }
  return left;
}

/** One event for each type among a filing's numbers, with the heaviest one's weight and in the words we have for all of them. */
export function eventsOf(items: string | null): Pick<CompanyEvent, 'type' | 'direction' | 'weight' | 'lastsDays' | 'detail'>[] {
  const by = new Map<string, Pick<CompanyEvent, 'type' | 'direction' | 'weight' | 'lastsDays' | 'detail'>>();
  for (const item of items?.split(',') ?? []) {
    const rule = (table.items as Record<string, { type: string; direction: number; weight: number; lasts_days: number } | undefined>)[item];
    if (!rule) continue;
    const one = { type: rule.type as EventType, direction: rule.direction as -1 | 0 | 1, weight: rule.weight as 1 | 2 | 3, lastsDays: rule.lasts_days, detail: (words.items as Record<string, string | undefined>)[item] ?? null }, had = by.get(rule.type);
    const heavier = !had || one.weight > had.weight ? one : had;
    by.set(rule.type, had ? { ...heavier, detail: [had.detail, one.detail].filter(Boolean).join('; ') } : one);
  }
  return [...by.values()];
}

/** From the first item on, and without the signatures: before that an 8-K's page has only the form's own words. */
const body = (text: string): string => { const from = text.search(/^item\s+\d\.\d\d/im), all = from < 0 ? text : text.slice(from), to = all.search(/^signatures?$/im); return (to > 0 ? all.slice(0, to) : all).trim(); };

/** Stores what one filing says. False when it can't be read: then it is marked too, because it will not read better tomorrow. */
async function store({ DB, RAW }: Env, by: Companies, f: Found, { filedAt, documents }: Submission, fetchedAt: string): Promise<boolean> {
  const number = f.accession.replaceAll('-', ''), about = { accession: f.accession, filedAt, fetchedAt, url: `https://www.sec.gov/Archives/edgar/data/${Number(f.cik)}/${number}/${f.accession}-index.htm` };
  let kept: object | null = null;
  if (f.form === '4') {
    try {
      const { issuer, amended, lines, bad } = readOwnership(documents[0]!.text), symbols = by.get(issuer) ?? [];
      // One of our companies can itself be the insider of another.
      await addInsiders(DB, symbols.flatMap(symbol => lines.map(line => ({ ...line, ...about, symbol }))), amended);
      kept = { ...about, form: f.form, symbols, lines, bad };
    } catch (error) { if (!(error instanceof BadRow)) throw error; }
  } else {
    const symbols = by.get(f.cik) ?? [], page = documents[0]!, release = documents.find(d => d.type.startsWith('EX-99')), abroad = f.form === '6-K';
    const found = abroad ? [{ type: table['6-K'].type as EventType, direction: 0 as const, weight: 1 as const, lastsDays: table['6-K'].lasts_days, detail: table['6-K'].words }] : eventsOf(f.items);
    // An amended form tells an event again. Its text is kept, and it is no second event.
    if (!f.amended) await addCompanyEvents(DB, symbols.flatMap(symbol => found.map(e => ({ ...e, symbol, confidence: 100, standing: 'confirmed' as const, source: 'sec', ref: f.accession, url: about.url, announcedAt: filedAt, fetchedAt }))));
    const text = pageText(page.text), own = abroad ? text : body(text), press = release && pageText(release.text);
    kept = { ...about, form: f.form, amended: f.amended, symbols, items: f.items, page: clip(own, PAGE), release: press === undefined ? null : clip(press, RELEASE), cut: page.cut || own.length > PAGE || !!release?.cut || (press?.length ?? 0) > RELEASE };
  }
  await RAW.put(filingKey(f.accession), await new Response(gzip(new Blob([JSON.stringify(kept ?? { ...about, form: f.form, unreadable: true })]).stream() as ReadableStream<Uint8Array>)).arrayBuffer());
  return kept !== null;
}

/** Reads the filings that were found, some at a time. */
async function readAll({ env, now, client, step }: Work, slot: string, found: readonly Found[], spare: number): Promise<{ kept: number; lost: number; newestAt: string | null }> {
  let kept = 0, lost = 0, newestAt: string | null = null, missing: string | null = null;
  for (let k = 0; k < found.length; k += FILINGS) {
    const some = found.slice(k, k + FILINGS), done = await step(`${slot} filings ${k + 1}`, async () => {
      const room = await roomAt(env.DB, now());
      if (room < some.length + spare) throw new Later();
      const by = await companies(env.DB), edgar = new Edgar(client(limitAt(now()))), all = { kept: 0, lost: 0, newestAt: null as string | null, missing: null as string | null };
      for (const f of await unread(env.RAW, some)) {
        const got = await edgar.filing(f);
        // One that isn't there, or is no filing, is left out. When SEC doesn't answer, the others are still read and this one is asked for again.
        if (!got.ok && got.drop.reason !== 'unreadable' && got.drop.status !== 404) { all.missing = said(got.drop); continue; }
        if (got.ok && await store(env, by, f, got.value, got.fetchedAt)) all.kept++; else all.lost++;
        if (got.ok && (all.newestAt ?? '') < got.value.filedAt) all.newestAt = got.value.filedAt;
      }
      return all;
    });
    kept += done.kept; lost += done.lost; missing ??= done.missing;
    if ((newestAt ?? '') < (done.newestAt ?? '')) newestAt = done.newestAt;
  }
  if (missing) throw new Failed(missing);
  return { kept, lost, newestAt };
}

const isLongAgo = (day: string, now: number): boolean => day < before(london(now).date, NEWS_DAYS);

/** The filings of a whole day. An 8-K's numbers are not in SEC's list of the day, so they come from what the evening run stored, or else from the company's own list. */
async function byIndex({ env, now, client, step }: Work, slot: string, day: string): Promise<Found[]> {
  const found = await step(`${slot} list`, async () => {
    const today = london(now()).date, room = await roomAt(env.DB, now());
    if (room < (isLongAgo(day, now()) ? FOR_TODAY + 100 : 20)) throw new Later();
    const by = await companies(env.DB), edgar = new Edgar(client(limitAt(now())));
    if (!by.size) throw new Later();
    const { days } = answered(await edgar.listedDays(day));
    // A day without a list is a holiday once a later day has one.
    if (!days.has(day)) { if ([...days].some(d => d > day)) return []; throw new Failed('the list of the day is not there yet'); }
    const { found: all, total } = answered(await edgar.filedOn(day, new Set(by.keys())));
    if (!total) throw new Failed('the list of the day is empty');
    return unread(env.RAW, all.filter(f => f.form === '4' || day >= before(today, events.days)));
  });
  const eights = found.filter(f => f.form === '8-K');
  if (!eights.length) return found;
  return step(`${slot} numbers`, async () => {
    const known = new Map<string, Pick<Found, 'items'>>((await eventsStored(env.DB, `${day}T00:00:00.000Z`)).map(f => [f.accession, f])), edgar = new Edgar(client(limitAt(now())));
    for (const cik of new Set(eights.filter(f => !known.get(f.accession)?.items).map(f => f.cik))) for (const f of answered(await edgar.recent(cik, day)).found) if (f.items) known.set(f.accession, f);
    return found.map(f => ({ ...f, items: known.get(f.accession)?.items ?? null }));
  });
}

async function byLists({ env, now, client, step }: Work, slot: string, day: string): Promise<Found[]> {
  const ciks = await step(`${slot} companies`, async () => { const all = [...(await companies(env.DB)).keys()].sort(); if (!all.length || await roomAt(env.DB, now()) < all.length + 50) throw new Later(); return all; });
  const found: Found[] = [];
  for (let k = 0; k < ciks.length; k += LISTS) found.push(...await step(`${slot} ${k + 1}`, async () => {
    const edgar = new Edgar(client(limitAt(now()))), some: Found[] = [];
    for (const cik of ciks.slice(k, k + LISTS)) some.push(...answered(await edgar.recent(cik, before(day, 3))).found);
    return unread(env.RAW, some);
  }));
  return found;
}

const byEvening = ({ env, step }: Work, slot: string, day: string): Promise<Found[]> =>
  step(`${slot} list`, async () => unread(env.RAW, await eventsStored(env.DB, `${before(day, 3)}T00:00:00.000Z`)));

export const secJob: Job = {
  source: 'sec', slots: now => secSlots(now, insiders.days), most: 3,
  async work(w, slot): Promise<Result> {
    const [way, day] = slot.split(':') as ['index' | 'lists' | 'evening', string];
    const found = await (way === 'index' ? byIndex : way === 'lists' ? byLists : byEvening)(w, slot, day);
    // A form of several people stands in the lists of several of our companies, and is one.
    const once = [...new Map(found.map(f => [f.accession, f])).values()], longAgo = way === 'index' && await w.step(`${slot} age`, () => Promise.resolve(isLongAgo(day, w.now()))), { kept, lost, newestAt } = await readAll(w, slot, once, longAgo ? FOR_TODAY : 0);
    return { items: once.length, kept, bytes: 0, newestAt, note: lost ? `${lost} filings could not be read` : null };
  },
};
