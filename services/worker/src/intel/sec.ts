// What companies and their insiders told the SEC: Form 4 line by line, and of an 8-K or a 6-K its event and its text (docs/36-intelligence.md sections 1 and 4).
import words from '../../../../config/filing-items.json';
import table from '../../../../config/intel-events.json';
import { events, insiders, sec as limits } from '../../../../config/intelligence.json';
import type { EventType } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { BadRow, clip } from '../providers/check.ts';
import { Edgar, type Found, type Submission } from '../providers/edgar.ts';
import type { Drop } from '../providers/client.ts';
import { ENGINE_SEC } from '../providers/endpoints.ts';
import { readOwnership } from '../providers/ownership.ts';
import { pageText } from '../providers/page.ts';
import { companyIds, eventsStored, nextEarningsAsOf } from '../storage/company.ts';
import { addCompanyEvents, addInsiders, type CompanyEvent } from '../storage/intel.ts';
import { gzip } from '../storage/payload.ts';
import { callsToAny, isListBeingBuilt, usageOf } from '../storage/raw.ts';
import { joinedSince, openMembers } from '../storage/universe.ts';
import { london } from '../run/schedule.ts';
import { Failed, Later, answered, said, type Job, type Result, type Work } from './job.ts';
import { isQuiet, lookNumber, quietEnds, secSlots } from './slots.ts';

const DAY = 86_400_000;
/** So many a step. */
const LISTS = 25, LONG_LISTS = 3, FILINGS = 10;
/** Between two calls of the engine, on top of the pace that everybody keeps: the app and the engine can ask at the same time. */
const PAUSE = 150;
/** Calls that are left alone while days of long ago are read: what is new today needs about this many. */
const FOR_TODAY = 250;
/** Days up to so many back are news; the others are read once, for what came before the engine did. */
const NEWS_DAYS = 7;
/** For so long a name counts as new on the list. Its id at the SEC is known after its first evening, and its earlier filings can take the calls of several days. */
const JOINED_DAYS = 14;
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

/** What asking again would not change. */
const isGone = ({ reason, status }: Drop): boolean => status === 404 || reason === 'unreadable' || reason === 'too_large';
/** Whatever comes next would not be answered either. */
const isOver = (drop: Drop | null): boolean => drop?.reason === 'down' || drop?.reason === 'allowance';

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

/** Reads the filings that were found, some at a time, until SEC stops answering. `missing`: why some are still to be read. */
async function readAll({ env, now, client, step, sleep }: Work, slot: string, found: readonly Found[], spare: number): Promise<{ kept: number; lost: number; newestAt: string | null; missing: Drop | null }> {
  let kept = 0, lost = 0, newestAt: string | null = null, missing: Drop | null = null;
  for (let k = 0; k < found.length && !isOver(missing); k += FILINGS) {
    const some = found.slice(k, k + FILINGS), done = await step(`${slot} filings ${k + 1}`, async () => {
      const room = await roomAt(env.DB, now());
      if (room < some.length + spare) throw new Later();
      const by = await companies(env.DB), edgar = new Edgar(client(limitAt(now()))), all = { kept: 0, lost: 0, newestAt: null as string | null, missing: null as Drop | null };
      for (const f of await unread(env.RAW, some)) {
        const got = await edgar.filing(f);
        await sleep(PAUSE);
        // One that isn't there, is refused by itself or is no filing is left out. When SEC doesn't answer, the others are still read and this one is asked for again.
        if (!got.ok && got.drop.status !== 403 && !isGone(got.drop)) { all.missing = got.drop; continue; }
        if (got.ok && await store(env, by, f, got.value, got.fetchedAt)) all.kept++; else all.lost++;
        if (got.ok && (all.newestAt ?? '') < got.value.filedAt) all.newestAt = got.value.filedAt;
      }
      return all;
    });
    kept += done.kept; lost += done.lost; missing = done.missing ?? missing;
    if ((newestAt ?? '') < (done.newestAt ?? '')) newestAt = done.newestAt;
  }
  return { kept, lost, newestAt, missing };
}

/** `without`: companies whose list did not come. `missing`: why some filings can't be opened yet. */
interface Listed { found: Found[]; without: number; missing: Drop | null }
/** An 8-K whose numbers aren't known would be marked as read with no event. SEC's list of the whole day brings it again. */
const isNumbered = (f: Found): boolean => f.form !== '8-K' || f.items !== null;

/** What these companies filed since then, by their own lists. One that doesn't come costs only itself. */
async function listsOf({ env, now, client, step, sleep }: Work, name: string, ciks: readonly string[], since: string, some: number): Promise<Listed> {
  const found: Found[] = [];
  let read = 0, last: Drop | null = null;
  for (let k = 0; k < ciks.length && !isOver(last); k += some) {
    const got = await step(`${name} ${k + 1}`, async () => {
      const edgar = new Edgar(client(limitAt(now()))), all: Found[] = [];
      let came = 0, drop: Drop | null = null;
      for (const cik of ciks.slice(k, k + some)) { const list = await edgar.recent(cik, since); if (list.ok) { came++; all.push(...list.found.filter(isNumbered)); } else drop = list.drop; await sleep(PAUSE); }
      return { found: await unread(env.RAW, all), came, drop };
    });
    found.push(...got.found); read += got.came; last = got.drop ?? last;
  }
  // When most are missing it is SEC and no company, and few calls were spent.
  if (last && read * 2 < ciks.length) throw new Failed(said(last), last);
  return { found, without: ciks.length - read, missing: null };
}

const isLongAgo = (day: string, now: number): boolean => day < before(london(now).date, NEWS_DAYS);

/** The filings of a whole day. An 8-K's numbers are not in SEC's list of the day, so they come from what the evening run stored, or else from the company's own list. */
async function byIndex({ env, now, client, step }: Work, slot: string, day: string): Promise<Listed> {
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
  if (!eights.length) return { found, without: 0, missing: null };
  return step(`${slot} numbers`, async () => {
    const known = new Map<string, Pick<Found, 'items'>>((await eventsStored(env.DB, `${day}T00:00:00.000Z`)).map(f => [f.accession, f])), edgar = new Edgar(client(limitAt(now()))), later = new Set<string>();
    let missing: Drop | null = null;
    for (const cik of new Set(eights.filter(f => !known.get(f.accession)?.items).map(f => f.cik))) {
      const list = await edgar.recent(cik, day);
      if (list.ok) { for (const f of list.found) if (f.items) known.set(f.accession, f); } else if (!isGone(list.drop)) { missing = list.drop; later.add(cik); }
    }
    // Where the company's list can still come, the filing waits for the next try. Where it can't, or doesn't say, the text is kept without an event.
    return { found: found.map(f => ({ ...f, items: known.get(f.accession)?.items ?? null })).filter(f => isNumbered(f) || !later.has(f.cik)), without: 0, missing };
  });
}

async function byLists(w: Work, slot: string, day: string): Promise<Listed> {
  const { env, now, step } = w, ciks = await step(`${slot} companies`, async () => { const all = [...(await companies(env.DB)).keys()].sort(); if (!all.length || await roomAt(env.DB, now()) < all.length + 50) throw new Later(); return all; });
  return listsOf(w, slot, ciks, before(day, 3), LISTS);
}

/** A name that came to the list later: the days before were read without it, once for good. So its own list is asked for them, as long as it is new. */
async function byJoined(w: Work, slot: string, day: string): Promise<Listed> {
  const { env, now, step } = w, ciks = await step(`${slot} companies`, async () => {
    const names = new Set(await joinedSince(env.DB, before(day, JOINED_DAYS))), all = [...await companies(env.DB)].filter(([, symbols]) => symbols.some(s => names.has(s))).map(([cik]) => cik).sort();
    if (all.length && await roomAt(env.DB, now()) < FOR_TODAY + all.length + FILINGS) throw new Later();
    return all;
  });
  const { found, ...rest } = await listsOf(w, slot, ciks, before(day, insiders.days), LONG_LISTS);
  return { ...rest, found: found.filter(f => f.form === '4' || (f.filedAt ?? day) >= before(day, events.days)) };
}

/** Whose lists are asked for at the n-th look: some of those that report today, and the others in turn, so that everybody comes before anybody comes again. */
export function newestNames(ciks: readonly string[], reporting: ReadonlySet<string>, n: number): string[] {
  const some = (all: readonly string[], size: number): string[] => Array.from({ length: Math.min(size, all.length) }, (_, k) => all[(n * size + k) % all.length]!);
  const first = some(ciks.filter(c => reporting.has(c)), limits.newest_reporting);
  return [...first, ...some(ciks.filter(c => !reporting.has(c)), limits.newest_names - first.length)];
}

/** A few companies' lists, all through the day. The list of the afternoon and what was found need their calls first. */
async function byNewest(w: Work, slot: string, due: string): Promise<Listed> {
  const { env, now, step } = w, day = due.slice(0, 10), ciks = await step(`${slot} companies`, async () => {
    const by = await companies(env.DB), all = [...by.keys()].sort(), at = new Date(now()).toISOString(), ahead = secSlots(now(), 0).some(s => s.id === `lists:${day}`) ? 0 : all.length + 50;
    if (!all.length || await roomAt(env.DB, now()) < limits.newest_leaves + limits.newest_names + ahead) throw new Later();
    const today = new Set((await nextEarningsAsOf(env.DB, [...by.values()].flat(), day, at)).filter(e => e.date === day).map(e => e.symbol));
    return newestNames(all, new Set(all.filter(c => by.get(c)!.some(s => today.has(s)))), lookNumber(Date.parse(`${due}Z`)));
  });
  return listsOf(w, slot, ciks, before(day, 3), LISTS);
}

const byEvening = async ({ env, step }: Work, slot: string, day: string): Promise<Listed> =>
  ({ found: await step(`${slot} list`, async () => unread(env.RAW, (await eventsStored(env.DB, `${before(day, 3)}T00:00:00.000Z`)).filter(isNumbered))), without: 0, missing: null });

export const secJob: Job = {
  source: 'sec', slots: now => secSlots(now, insiders.days), most: 3,
  async work(own, slot): Promise<Result> {
    // A build of the list of names has a pace of its own, and together the two could pass SEC's ten a second. So no step begins beside one.
    const w: Work = { ...own, step: (name, work) => own.step(name, async () => { if (await isListBeingBuilt(own.env.DB, own.now())) throw new Later(); return work(); }) };
    const way = slot.slice(0, slot.indexOf(':')) as 'index' | 'lists' | 'joined' | 'evening' | 'newest', day = slot.slice(way.length + 1);
    const { found, without, missing: unlisted } = await { index: byIndex, lists: byLists, joined: byJoined, evening: byEvening, newest: byNewest }[way](w, slot, day);
    // A form of several people stands in the lists of several of our companies, and is one.
    const once = [...new Map(found.map(f => [f.accession, f])).values()], longAgo = way === 'index' && await w.step(`${slot} age`, () => Promise.resolve(isLongAgo(day, w.now())));
    const { kept, lost, newestAt, missing: unopened } = await readAll(w, slot, once, longAgo || way === 'joined' ? FOR_TODAY : 0), missing = unlisted ?? unopened;
    // The next morning's `index`, or the next day's `joined`, brings what is missing. To ask for all the lists again now would use up the day's calls.
    const isMadeUp = way === 'lists' || way === 'joined' || way === 'newest';
    if (missing && !isMadeUp) throw new Failed(said(missing), missing);
    const notes = [without && `${without} companies' lists did not come`, lost && `${lost} filings could not be read`, missing && `not all filings were opened: ${said(missing)}`].filter(Boolean);
    return { items: once.length, kept, bytes: 0, newestAt, note: notes.join('; ') || null };
  },
};
