// INT-001, INT-002, INT-004 and the shared day of the SEC: what a turn of the engine does, what it leaves for later, and what it never touches.
import { introspectWorkflowInstance } from 'cloudflare:test';
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import settings from '../../../../config/intelligence.json';
import tradingLimits from '../../../../config/providers.json';
import concepts from '../../../../config/sec-concepts.json';
import trading from '../../../../config/trading.json';
import { filingKey, newestNames, roomAt, secJob } from '../../src/intel/sec.ts';
import { Failed, Later, type Job } from '../../src/intel/job.ts';
import { macroJobs } from '../../src/intel/macro.ts';
import { PAST, jobsOf, pastIsDue, readPast, turn } from '../../src/intel/run.ts';
import { gapAfter, isQuiet, lookNumber, newYorksNight, quarters, quietEnds, secSlots, threeADay } from '../../src/intel/slots.ts';
import { startIntel, startPast } from '../../src/intel/workflow.ts';
import { BUILD_CALLS } from '../../src/run/build-universe.ts';
import type { Endpoint } from '../../src/providers/endpoints.ts';
import { SAMPLES, fakeProviders, type FakeAnswer } from '../../src/providers/fake.ts';
import type { Steps } from '../../src/run/daily.ts';
import { addFilings } from '../../src/storage/company.ts';
import { daysAheadAsOf } from '../../src/storage/intel.ts';
import type { Env } from '../../src/env.ts';
import { makeEnv } from '../helpers.ts';
import { byName, emptied, gkgLine, zipOf } from './made.ts';

const DB = bindings.DB, RAW = bindings.RAW, at = (t: string): number => Date.parse(t), HOUR = 3_600_000;
/** Time runs as the code works: a wait takes as long as it says, a step a second. */
const clockAt = (t: string): { now: () => number; sleep: (ms: number) => Promise<void> } => { let now = at(t); return { now: () => now, sleep: async ms => { now += ms; } }; };
const stepsOn = (clock: ReturnType<typeof clockAt>): Steps & { names: string[]; slept: number[] } => {
  const names: string[] = [], slept: number[] = [];
  return { names, slept, do: async (name, work) => { if (names.includes(name)) throw new Error(`two steps are called "${name}"`); names.push(name); await clock.sleep(1000); return JSON.parse(JSON.stringify((await work()) ?? null)) as Awaited<ReturnType<typeof work>>; }, sleep: async (_, ms) => { slept.push(ms); await clock.sleep(ms); } };
};
const rows = async (sql: string): Promise<Record<string, unknown>[]> => (await DB.prepare(sql).all()).results;
const tries = (source: string): Promise<Record<string, unknown>[]> => rows(`SELECT slot, ok, items, kept, note FROM intel_fetches WHERE source = '${source}' ORDER BY started_at, slot, id`);
const go = async (when: string, jobs: readonly Job[], over: Partial<Record<Endpoint, FakeAnswer>> = {}, env: Partial<Env> = {}): Promise<{ done: number; failed: number; steps: string[]; clock: ReturnType<typeof clockAt> }> => {
  const clock = clockAt(when), steps = stepsOn(clock);
  return { ...await turn({ env: makeEnv(env), steps, clock, jobs, transport: fakeProviders(over) }), steps: steps.names, clock };
};

beforeEach(async () => {
  await emptied('sec_filings', 'universe_members', 'economic_events');
  for (const { key } of (await RAW.list()).objects) await RAW.delete(key);
});

test('a slot is due by its time alone; the evening run has 20:45 to 23:00 in London to itself, in winter and summer', () => {
  expect(quarters(at('2026-12-30T10:22:00Z')).map(s => s.id)).toEqual(expect.arrayContaining(['20261229103000', '20261230101500']));
  expect(quarters(at('2026-12-30T10:22:00Z'))).toHaveLength(96);
  expect(['20:44', '20:45', '22:59', '23:00'].map(t => isQuiet(at(`2026-12-30T${t}:00Z`)))).toEqual([false, true, true, false]);
  expect(['19:44', '19:45', '21:59', '22:00'].map(t => isQuiet(at(`2027-07-01T${t}:00Z`)))).toEqual([false, true, true, false]);
  expect(new Date(quietEnds(at('2027-07-01T20:00:00Z'))).toISOString()).toBe('2027-07-01T22:00:00.000Z');
  expect(['2026-12-30T07:00:00Z', '2026-12-30T07:10:00Z', '2026-12-30T16:00:00Z', '2026-12-30T23:30:00Z'].map(t => threeADay(at(t))[0]!.id)).toEqual(['2026-12-29T19:30', '2026-12-30T07:10', '2026-12-30T15:10', '2026-12-30T19:30']);
  const sec = (t: string): string[] => secSlots(at(t), 5).map(s => s.id);
  expect(sec('2026-12-30T08:00:00Z')).toEqual(['evening:2026-12-29', 'index:2026-12-28', 'index:2026-12-25']); // Wednesday; the 26th and 27th are a weekend
  expect(sec('2026-12-30T16:00:00Z')).toEqual(['lists:2026-12-30', 'joined:2026-12-30', 'index:2026-12-29', 'index:2026-12-28', 'index:2026-12-25', 'newest:2026-12-30T16:00']);
  expect(sec('2026-12-30T23:07:00Z')).toEqual(['evening:2026-12-30', 'index:2026-12-29', 'index:2026-12-28', 'index:2026-12-25']);
  expect([1, 2, 3, 20].map(n => gapAfter(n) / 60_000)).toEqual([15, 30, 60, 360]);
});

test('the newest lists: each quarter of an hour from six in New York, each half hour once it is open, and nothing at a weekend or beside the evening run', () => {
  const look = (t: string): string | undefined => secSlots(at(t), 0).find(s => s.id.startsWith('newest'))?.id.slice(7);
  expect(['10:59', '11:00', '11:22', '14:29', '14:37', '14:59', '15:07', '20:44', '20:45', '23:07', '23:59'].map(t => look(`2027-01-04T${t}:00Z`)?.slice(11))).toEqual([undefined, '11:00', '11:15', '14:15', '14:30', '14:30', '15:00', '20:30', undefined, undefined, undefined]);
  expect(['09:59', '10:07', '13:37', '19:44', '19:45'].map(t => look(`2027-07-01T${t}:00Z`)?.slice(11))).toEqual([undefined, '10:00', '13:30', '19:30', undefined]);
  expect([look('2027-01-05T00:07:00Z'), look('2027-01-02T03:07:00Z')]).toEqual([undefined, undefined]);
  expect([look('2027-01-03T15:07:00Z'), secSlots(at('2027-01-04T15:07:00Z'), 0).find(s => s.id.startsWith('newest'))!.until]).toEqual([undefined, at('2027-01-04T15:30:00Z')]);
});

test('whose lists are asked for: half of them those that report today, and everybody once before anybody comes again', () => {
  const all = Array.from({ length: 130 }, (_, k) => String(k).padStart(10, '0')), day: number[] = [];
  for (let t = at('2027-01-04T11:00:00Z'); t < at('2027-01-04T20:45:00Z'); t += 900_000) for (const s of secSlots(t, 0)) if (s.id.startsWith('newest') && s.due === t) day.push(lookNumber(t));
  expect([day.length, day.at(-1)! - day[0]!]).toEqual([27, 26]); // one after the other
  const quiet = day.map(n => newestNames(all, new Set(), n)), first = quiet.slice(0, 11).flat();
  expect([new Set(quiet.map(q => q.length)), new Set(first).size, first.length]).toEqual([new Set([12]), 130, 132]);
  const few = new Set(all.slice(20, 23)), many = new Set(all.slice(40, 60));
  for (const n of day) expect([newestNames(all, few, n).filter(c => few.has(c)).length, new Set(newestNames(all, few, n)).size]).toEqual([3, 12]);
  expect([new Set(newestNames(all, many, day[0]!).filter(c => many.has(c))).size, new Set(day.slice(0, 4).flatMap(n => newestNames(all, many, n).filter(c => many.has(c)))).size]).toEqual([6, 20]);
  expect([newestNames(['a'], new Set(), 7), newestNames(['a', 'b'], new Set(['b']), 7), newestNames([], new Set(), 7)]).toEqual([['a'], ['b', 'a'], []]);
});

test('the BLS has one slot a day, just after midnight in New York, in winter, in summer and when the clocks change', () => {
  const slot = (t: string): string[] => newYorksNight(at(t)).map(s => `${s.id}, ${new Date(s.due).toISOString()} to ${new Date(s.until).toISOString()}`);
  expect(slot('2026-12-30T05:04:59Z')).toEqual(['2026-12-29T00:05 New York, 2026-12-29T05:05:00.000Z to 2026-12-30T05:05:00.000Z']);
  expect(slot('2026-12-30T05:07:00Z')).toEqual(['2026-12-30T00:05 New York, 2026-12-30T05:05:00.000Z to 2026-12-31T05:05:00.000Z']);
  expect(slot('2026-12-31T04:52:00Z')).toEqual(slot('2026-12-30T05:07:00Z'));
  expect(slot('2027-07-01T04:07:00Z')).toEqual(['2027-07-01T00:05 New York, 2027-07-01T04:05:00.000Z to 2027-07-02T04:05:00.000Z']);
  expect(slot('2027-03-14T12:07:00Z')).toEqual(['2027-03-14T00:05 New York, 2027-03-14T05:05:00.000Z to 2027-03-15T04:05:00.000Z']);
  expect(slot('2027-11-07T12:07:00Z')).toEqual(['2027-11-07T00:05 New York, 2027-11-07T04:05:00.000Z to 2027-11-08T05:05:00.000Z']);
});

const job = (source: string, work: Job['work'], slots: Job['slots'] = threeADay, most = 1): Job => ({ source, slots, most, work });
const fine = { items: 1, kept: 1, bytes: 0, newestAt: null, note: null };

test('a source that fails is written down with the reason, tried again after a growing gap, and stops no other', async () => {
  let asked = 0;
  const broken = job('one', w => w.step('x', () => { asked++; throw new Failed('it said no'); })), odd = job('two', w => w.step('x', () => { throw new TypeError('secret words'); })), good = job('three', w => w.step('x', async () => fine)), all = [broken, odd, good];
  expect(await go('2026-12-30T10:07:00Z', all)).toMatchObject({ done: 1, failed: 2 });
  expect([await tries('one'), await tries('two'), await tries('three')]).toMatchObject([[{ slot: '2026-12-30T07:10', ok: 0, note: 'it said no' }], [{ ok: 0, note: 'it stopped (TypeError)' }], [{ ok: 1, items: 1 }]]);
  await go('2026-12-30T10:15:00Z', all); // too early for a second try
  expect(asked).toBe(1);
  await go('2026-12-30T10:23:00Z', all);
  await go('2026-12-30T10:40:00Z', all); // half an hour has not passed
  expect([asked, (await tries('one')).length, (await tries('three')).length]).toEqual([2, 2, 1]);
});

test('what there is no room for is no failure, and a turn that is over begins no more', async () => {
  expect(await go('2026-12-30T10:07:00Z', [job('one', w => w.step('x', () => { throw new Later(); }))])).toMatchObject({ done: 0, failed: 0 });
  expect(await tries('one')).toEqual([]);
  const clock = clockAt('2026-12-30T10:07:00Z'), slow = job('slow', async w => { await w.step(`a`, async () => clock.sleep(14 * 60_000)); return w.step('b', async () => fine); });
  expect(await turn({ env: makeEnv(), steps: stepsOn(clock), clock, jobs: [slow, job('next', w => w.step('x', async () => fine))] })).toEqual({ done: 0, failed: 0 });
});

test('a step that gives nothing back is done like any other', async () => {
  expect(await go('2026-12-30T10:07:00Z', [job('one', async w => { await w.step('a', () => Promise.resolve()); return w.step('b', async () => fine); })])).toMatchObject({ done: 1, failed: 0 });
});

test('from 20:45, and while an evening run is still at work, nothing is asked', async () => {
  let asked = 0;
  const one = job('one', w => w.step('x', async () => { asked++; return fine; }));
  await go('2026-12-30T20:52:00Z', [one]);
  // A job that began before stops between two steps.
  const clock = clockAt('2026-12-30T20:40:00Z');
  await turn({ env: makeEnv(), steps: stepsOn(clock), clock, jobs: [job('two', async w => { await w.step('a', () => clock.sleep(6 * 60_000)); return w.step('b', async () => { asked++; return fine; }); })] });
  const event = (status: string, t: string): Promise<unknown> => DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES (?1, 'daily-paper-2026-12-30', ?2, ?3)").bind(`${status}-${t}`, status, t).run();
  await event('running', '2026-12-30T21:15:00.000Z');
  await go('2026-12-30T23:07:00Z', [one]);
  expect(asked).toBe(0);
  await go('2026-12-31T03:22:00Z', [one]); // it was cut off: six hours are enough
  expect(asked).toBe(1);
  await event('complete', '2026-12-31T04:00:00.000Z');
});

test('GDELT: what was missed is made up for, the oldest first and some at a time, and a file that is late is asked for again', async () => {
  const zip = await zipOf('x.csv', [gkgLine('20261230101500', 0, { title: 'Alpha Example opens a plant' })]), asked: string[] = [], m = byName({ 'Alpha Example': 'AAA' }), gdelt = jobsOf(m).filter(j => j.source === 'gdelt');
  const answers = (late: string): Partial<Record<Endpoint, FakeAnswer>> => ({ 'gdelt.gkg': url => { const stamp = url.pathname.slice(9, 23); asked.push(stamp); return stamp === late ? new Response('', { status: 404 }) : new Response(zip.slice()); } });
  expect(await go('2026-12-30T10:22:00Z', gdelt, answers('20261229110000'))).toMatchObject({ done: 7, failed: 1 });
  expect(asked).toEqual(['20261229103000', '20261229104500', '20261229110000', '20261229111500', '20261229113000', '20261229114500', '20261229120000', '20261229121500']);
  expect((await tries('gdelt'))[2]).toMatchObject({ slot: '20261229110000', ok: 0, note: 'gdelt.gkg refused (404)' });
  asked.length = 0;
  await go('2026-12-30T10:37:30Z', gdelt, answers(''));
  expect(asked.slice(0, 2)).toEqual(['20261229110000', '20261229123000']);
  expect(await rows('SELECT symbol, state FROM intel_mentions')).toEqual([{ symbol: 'AAA', state: 'counts' }]); // one article, however many files have it
});

const CIK = '0000000001', long = (n: number): string => `0000000001-26-0000${n}`;
async function company(): Promise<void> {
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) VALUES ('m', 'v', 'AAA', 'Alpha', 'us_equity', 'us', 'Technology', 1, '1', '2026-01-01')").run();
  await addFilings(DB, [{ symbol: 'AAA', cik: CIK, accession: long(10), form: '10-Q', filedAt: '2026-10-30T20:05:00.000Z', period: null, title: null, url: 'https://www.sec.gov/x', items: null, rawId: 'r', fetchedAt: '2026-10-31T00:00:00.000Z' }]);
}
const eightK = `<SEC-HEADER>\n<ACCEPTANCE-DATETIME>20261230160500\n</SEC-HEADER>\n<DOCUMENT>\n<TYPE>8-K\n<TEXT>\n<p>FORM 8-K</p><p>Item 2.02 Results.</p><p>A release is attached.</p><p>SIGNATURES</p><p>A. Person</p>\n</TEXT>\n</DOCUMENT>\n<DOCUMENT>\n<TYPE>EX-99.1\n<TEXT>\n<p>Alpha reports ${'more '.repeat(6000)}</p>\n</TEXT>\n</DOCUMENT>\n`;
const filing: FakeAnswer = url => new Response(url.pathname.includes('000019') ? eightK : String(SAMPLES['sec.filing']));
const sec: Partial<Record<Endpoint, FakeAnswer>> = { 'sec.recent': () => Response.json(SAMPLES['sec.recent']), 'sec.filing': filing };
const kept = async (n: number): Promise<Record<string, unknown>> => JSON.parse(await new Response((await RAW.get(filingKey(long(n))))!.body.pipeThrough(new DecompressionStream('gzip'))).text()) as Record<string, unknown>;

test("SEC's list of the day before gives an insider's trades line by line, an event and its text; the same day again asks for nothing", async () => {
  await company();
  const only = { ...secJob, slots: (now: number) => secSlots(now, 90).filter(s => s.id === 'index:2026-12-30') };
  expect(await go('2026-12-31T10:07:00Z', [only], sec)).toMatchObject({ done: 1, failed: 0 });
  expect(await tries('sec')).toEqual([{ slot: 'index:2026-12-30', ok: 1, items: 2, kept: 2, note: null }]);
  expect(await rows('SELECT * FROM intel_insiders')).toMatchObject([{ symbol: 'AAA', person_key: '0000000099', role: 'ceo', kind: 'buy', qty: '1000', price: '101.25', value_cents: 10_125_000, traded_on: '2026-12-29', filed_at: '2026-12-30T21:30:00.000Z', url: 'https://www.sec.gov/Archives/edgar/data/1/000000000126000020/0000000001-26-000020-index.htm' }]);
  expect(await rows('SELECT symbol, type, direction, weight, standing, source, ref, detail, announced_at FROM intel_events')).toMatchObject([{ symbol: 'AAA', type: 'earnings', direction: 0, weight: 2, standing: 'confirmed', source: 'sec', ref: long(19), announced_at: '2026-12-30T21:05:00.000Z' }]);
  const text = await kept(19);
  expect(text).toMatchObject({ items: '2.02,9.01', page: 'Item 2.02 Results.\nA release is attached.', cut: true, symbols: ['AAA'] });
  expect(String(text.release).length).toBeLessThanOrEqual(16_000);
  // Once more by the company's own list in the afternoon: both filings are there already.
  let opened = 0;
  await go('2026-12-31T15:52:00Z', [{ ...secJob, slots: now => secSlots(now, 0).filter(s => s.id.startsWith('lists')) }], { ...sec, 'sec.filing': () => { opened++; return new Response('', { status: 500 }); } });
  expect([opened, (await tries('sec')).at(-1)]).toMatchObject([0, { slot: 'lists:2026-12-31', ok: 1, items: 0 }]);
});

test('a filing of this morning is read before New York opens; one whose numbers are not known yet waits, and without room nothing is asked', async () => {
  await company();
  const mine: string[] = [], today = (t: string, over: Partial<Record<Endpoint, FakeAnswer>> = {}): ReturnType<typeof go> => go(t, [{ ...secJob, slots: now => secSlots(now, 0).filter(s => s.id.startsWith('newest')) }], { ...sec, ...over, 'sec.recent': url => { mine.push(url.pathname); return (over['sec.recent'] ?? sec['sec.recent']!)(url); } });
  const list = (items: string): FakeAnswer => () => Response.json({ filings: { recent: { form: ['8-K'], accessionNumber: [long(19)], filingDate: ['2026-12-31'], acceptanceDateTime: ['2026-12-31T12:05:00.000Z'], items: [items] } } });
  expect(await today('2026-12-31T12:07:00Z', { 'sec.recent': list('') })).toMatchObject({ done: 1, failed: 0 });
  expect([await RAW.head(filingKey(long(19))), (await rows('SELECT id FROM intel_events')).length]).toEqual([null, 0]);
  const { clock } = await today('2026-12-31T12:22:00Z', { 'sec.recent': list('2.02,9.01') });
  expect(await tries('sec')).toMatchObject([{ slot: 'newest:2026-12-31T12:00', items: 0 }, { slot: 'newest:2026-12-31T12:15', ok: 1, items: 1, kept: 1 }]);
  expect(await rows('SELECT symbol, type, ref FROM intel_events')).toEqual([{ symbol: 'AAA', type: 'earnings', ref: long(19) }]);
  expect(clock.now()).toBeLessThan(at('2026-12-31T12:24:00Z'));
  // What is left of the day is for the afternoon's round of all lists and for what was found.
  await spent(450, 'sec.filing', '2026-12-31T12:30:00.000Z');
  expect([await today('2026-12-31T12:37:00Z'), mine.length]).toMatchObject([{ done: 0, failed: 0 }, 2]);
  expect([await today('2026-12-31T16:07:00Z'), mine.length]).toMatchObject([{ done: 1, failed: 0 }, 3]); // that round has had its turn
  await spent(40, 'sec.recent', '2026-12-31T16:10:00.000Z');
  expect([await today('2026-12-31T16:37:00Z'), mine.length]).toMatchObject([{ done: 0, failed: 0 }, 3]);
  expect(await tries('sec')).toHaveLength(3); // so "last read" stays at the time of the last look
});

test('an amended form adds only what was not told; a filing that is none is counted; a day off has no list', async () => {
  await company();
  const one = (slot: string): Job[] => [{ ...secJob, slots: now => secSlots(now, 90).filter(s => s.id === slot) }], xml = String(SAMPLES['sec.filing']);
  await go('2026-12-31T10:07:00Z', one('index:2026-12-30'), sec);
  const lines = (day: string, ...all: [string, number][]): string => all.map(([form, n]) => `1|ALPHA|${form}|${day}|edgar/data/1/${long(n)}.txt`).join('\n');
  const listed = (...days: string[]): FakeAnswer => () => Response.json({ directory: { item: days.map(d => ({ name: `master.${d}.idx` })) } });
  const over = { ...sec, 'sec.index_days': listed('20261228', '20261230'), 'sec.index': () => new Response(lines('20261228', ['4/A', 21], ['4', 22])), 'sec.filing': (url: URL) => new Response(url.pathname.includes('000021') ? xml.replace('<documentType>4<', '<documentType>4/A<').replace('</nonDerivativeTransaction>', '</nonDerivativeTransaction><nonDerivativeTransaction><transactionDate><value>2026-12-24</value></transactionDate><transactionCode>S</transactionCode><transactionShares><value>5</value></transactionShares></nonDerivativeTransaction>') : '<html>Sorry</html>') };
  expect(await go('2026-12-31T10:22:00Z', one('index:2026-12-28'), over)).toMatchObject({ done: 1 });
  expect((await tries('sec')).at(-1)).toMatchObject({ items: 2, kept: 1, note: '1 filings could not be read' });
  expect(await rows('SELECT accession, traded_on, kind, value_cents FROM intel_insiders ORDER BY traded_on')).toEqual([{ accession: long(21), traded_on: '2026-12-24', kind: 'sale', value_cents: null }, { accession: long(20), traded_on: '2026-12-29', kind: 'buy', value_cents: 10_125_000 }]);
  expect(await go('2026-12-31T10:37:00Z', one('index:2026-12-29'), over)).toMatchObject({ done: 1 }); // a later day has a list
  expect(await go('2026-12-31T10:52:00Z', one('index:2026-12-25'), { ...over, 'sec.index_days': listed('20261224') })).toMatchObject({ failed: 1 });
});

test.each([['the form first', ['4', '4/A']], ['the amended one first', ['4/A', '4']]])('a trade that a form and its amendment both tell is counted once, %s; a form filed in two parts is counted whole', async (_, [first, second]) => {
  await company();
  // The days before are read newest first.
  const xml = String(SAMPLES['sec.filing']), trade = '<nonDerivativeTransaction><transactionDate><value>2026-12-24</value></transactionDate><transactionCode>S</transactionCode><transactionShares><value>5</value></transactionShares></nonDerivativeTransaction>';
  const read = async (n: number, form: string, also = ''): Promise<void> => {
    const over = { ...sec, 'sec.recent': () => Response.json({ filings: { recent: { form: [form], accessionNumber: [long(n)], filingDate: ['2026-12-30'], acceptanceDateTime: ['2026-12-30T21:30:00.000Z'], items: [''] } } }), 'sec.filing': () => new Response(xml.replace('<documentType>4<', `<documentType>${form}<`).replace('</nonDerivativeTransaction>', `</nonDerivativeTransaction>${also}`)) };
    await go(`2026-12-${String(n)}T15:52:00Z`, [{ ...secJob, slots: now => secSlots(now, 0) }], over);
  };
  await read(28, first!);
  await read(29, second!, trade);
  expect(await rows('SELECT accession, traded_on, amended FROM intel_insiders ORDER BY traded_on')).toEqual([{ accession: long(29), traded_on: '2026-12-24', amended: second === '4/A' ? 1 : 0 }, { accession: long(28), traded_on: '2026-12-29', amended: first === '4/A' ? 1 : 0 }]);
  await emptied();
  await read(30, '4');
  await read(31, '4');
  expect(await rows('SELECT accession FROM intel_insiders ORDER BY accession')).toEqual([{ accession: long(30) }, { accession: long(31) }]);
});

test('after the evening the filings that run stored are opened, without another list; when SEC stops answering, the rest is made up for', async () => {
  await company();
  for (const [n, items] of [[19, '2.02,9.01'], [23, '5.02']] as const) await addFilings(DB, [{ symbol: 'AAA', cik: CIK, accession: long(n), form: '8-K', filedAt: '2026-12-30T21:05:00.000Z', period: null, title: null, url: 'https://www.sec.gov/x', items, rawId: 'r', fetchedAt: '2026-12-30T21:20:00.000Z' }]);
  const asked: string[] = [], evening: Job[] = [{ ...secJob, slots: now => secSlots(now, 0).filter(s => s.id.startsWith('evening')) }];
  const answers = (down: boolean): Partial<Record<Endpoint, FakeAnswer>> => ({ 'sec.filing': url => { asked.push(url.pathname.slice(-24, -4)); return down && url.pathname.includes('000023') ? new Response('', { status: 503 }) : new Response(eightK); }, 'sec.recent': () => { throw new Error('no list is asked for'); } });
  expect(await go('2026-12-30T23:07:00Z', evening, answers(true))).toMatchObject({ failed: 1 });
  expect((await tries('sec'))[0]!.note).toContain('sec.filing');
  asked.length = 0;
  expect(await go('2026-12-30T23:22:30Z', evening, answers(false))).toMatchObject({ done: 1 });
  expect(asked).toEqual([long(23)]);
  expect((await rows('SELECT type FROM intel_events ORDER BY type')).map(r => r.type)).toEqual(['earnings', 'other']);
});

/** So many companies of ours, each with one report by which its id is known, on the list from a day on. */
const companiesFrom = async (version: string, day: string, ...ids: number[]): Promise<void> => {
  for (const n of ids) {
    await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) VALUES (?1, ?2, ?3, ?3, 'us_equity', 'us', 'Technology', ?4, '1', ?5)").bind(`${version}-${n}`, version, `N${n}`, n, day).run();
    await addFilings(DB, [{ symbol: `N${n}`, cik: String(n).padStart(10, '0'), accession: `${String(n).padStart(10, '0')}-26-000001`, form: '10-Q', filedAt: '2026-10-30T20:05:00.000Z', period: null, title: null, url: 'https://www.sec.gov/x', items: null, rawId: 'r', fetchedAt: '2026-10-31T00:00:00.000Z' }]);
  }
};
/** One company's own list. */
const listOf = (...all: [accession: string, form: string, day: string, items?: string][]): Response => Response.json({ filings: { recent: { accessionNumber: all.map(f => f[0]), form: all.map(f => f[1]), filingDate: all.map(f => f[2]), acceptanceDateTime: all.map(f => `${f[2]}T21:30:00.000Z`), items: all.map(f => f[3] ?? '') } } });
const cikIn = (url: URL): number => Number(/CIK(\d+)/.exec(url.pathname)![1]);
const secOnly = (way: string): Job[] => [{ ...secJob, slots: now => secSlots(now, 90).filter(s => s.id.startsWith(way)) }];
const ids = (n: number): number[] => Array.from({ length: n }, (_, k) => k + 1);

test("a company's own list that fails costs only itself; filings that then don't open are left to the next morning, and no list is asked for twice", async () => {
  await companiesFrom('v', '2026-01-01', ...ids(4));
  let lists = 0, opened = 0, down = false;
  const over: Partial<Record<Endpoint, FakeAnswer>> = {
    'sec.recent': url => { lists++; const n = cikIn(url); return n === 2 ? new Response('', { status: 404 }) : listOf([`${String(n).padStart(10, '0')}-26-000030`, '4', '2026-12-30']); },
    'sec.filing': () => { opened++; return down ? new Response('', { status: 503 }) : new Response(String(SAMPLES['sec.filing'])); },
  };
  expect(await go('2026-12-30T15:52:00Z', secOnly('lists'), over)).toMatchObject({ done: 1 });
  expect([lists, opened, await tries('sec')]).toMatchObject([4, 3, [{ ok: 1, items: 3, kept: 3, note: "1 companies' lists did not come" }]]);
  await emptied();
  for (const { key } of (await RAW.list()).objects) await RAW.delete(key);
  down = true; lists = 0;
  expect(await go('2026-12-30T15:52:00Z', secOnly('lists'), over)).toMatchObject({ done: 1 });
  expect((await tries('sec'))[0]).toMatchObject({ ok: 1, kept: 0, note: "1 companies' lists did not come; not all filings were opened: sec.filing failing (503)" });
  await go('2026-12-30T16:37:00Z', secOnly('lists'), over);
  expect(lists).toBe(4);
});

test('when SEC gives no answer to the lists, few calls are spent and the slot is tried again', async () => {
  await companiesFrom('v', '2026-01-01', ...ids(60));
  let lists = 0;
  expect(await go('2026-12-30T15:52:00Z', secOnly('lists'), { 'sec.recent': () => { lists++; return new Response('', { status: 503 }); } })).toMatchObject({ failed: 1 });
  expect([lists, await tries('sec')]).toMatchObject([12, [{ ok: 0, note: 'sec.recent down' }]]);
});

const dayList = (...all: [form: string, accession: string][]): Partial<Record<Endpoint, FakeAnswer>> => ({ 'sec.index_days': () => Response.json({ directory: { item: [{ name: 'master.20261230.idx' }] } }), 'sec.index': () => new Response(all.map(([form, accession]) => `1|ALPHA|${form}|20261230|edgar/data/1/${accession}.txt`).join('\n')) });
test('one filing that SEC refuses is left out and counted, and the others are read; when it refuses them all it is asked for no more', async () => {
  await company();
  const list = dayList(...[31, 32, 33, 34, 35].map((n): [string, string] => ['4', long(n)])), xml = String(SAMPLES['sec.filing']), asked: string[] = [];
  const refusing = (all: boolean): FakeAnswer => url => { asked.push(url.pathname.slice(-24, -4)); return all || url.pathname.includes('000031') ? new Response('', { status: 403 }) : new Response(xml); };
  expect(await go('2026-12-31T10:07:00Z', secOnly('index:2026-12-30'), { ...list, 'sec.filing': refusing(true) })).toMatchObject({ failed: 1 });
  expect([asked, (await tries('sec'))[0]!.note]).toEqual([[long(31), long(32), long(33)], 'sec.filing down']);
  asked.length = 0;
  expect(await go('2026-12-31T10:37:00Z', secOnly('index:2026-12-30'), { ...list, 'sec.filing': refusing(false) })).toMatchObject({ done: 1 });
  expect([asked, (await tries('sec'))[1]]).toMatchObject([[31, 32, 33, 34, 35].map(long), { ok: 1, items: 5, kept: 4, note: '1 filings could not be read' }]);
  // A list that is refused still means that SEC refuses us.
  let calls = 0;
  await go('2026-12-31T10:52:00Z', secOnly('index:2026-12-29'), { 'sec.index_days': () => { calls++; return new Response('', { status: 403 }); } });
  expect([calls, (await tries('sec')).at(-1)!.note]).toEqual([1, 'sec.index_days refused (403)']);
});

test("an 8-K without its numbers is not marked as read: the evening leaves it to SEC's list of the day, and that waits for the company's own list", async () => {
  await company();
  await addFilings(DB, [{ symbol: 'AAA', cik: CIK, accession: long(19), form: '8-K', filedAt: '2026-12-30T21:05:00.000Z', period: null, title: null, url: 'https://www.sec.gov/x', items: null, rawId: 'r', fetchedAt: '2026-12-30T21:20:00.000Z' }]);
  expect(await go('2026-12-30T23:07:00Z', secOnly('evening'), sec)).toMatchObject({ done: 1 });
  expect((await RAW.list()).objects).toEqual([]);
  const list = dayList(['8-K', long(19)], ['4', long(20)]), index = secOnly('index:2026-12-30');
  expect(await go('2026-12-31T10:07:00Z', index, { ...sec, ...list, 'sec.recent': () => new Response('', { status: 503 }) })).toMatchObject({ failed: 1 });
  expect([(await RAW.list({ prefix: 'intel/' })).objects.map(o => o.key), await rows('SELECT id FROM intel_events')]).toEqual([[filingKey(long(20))], []]);
  expect(await go('2026-12-31T10:37:00Z', index, { ...sec, ...list })).toMatchObject({ done: 1 });
  expect(await rows('SELECT type, ref FROM intel_events')).toEqual([{ type: 'earnings', ref: long(19) }]);
});

test('a name that comes to the list later gets its earlier filings, though those days were read before; the names of the first list do not', async () => {
  await companiesFrom('v1', '2026-12-05', 1, 2);
  const lists: number[] = [], opened: string[] = [], n = (k: number): string => `0000000003-26-0000${k}`;
  const over: Partial<Record<Endpoint, FakeAnswer>> = {
    'sec.recent': url => { lists.push(cikIn(url)); return listOf([n(41), '4', '2027-01-03'], [n(42), '8-K', '2026-12-20', '5.02'], [n(43), '8-K', '2026-11-20', '5.02'], [n(44), '4', '2026-10-20'], [n(45), '4', '2026-09-20'], [n(46), '8-K', '2026-12-21']); },
    'sec.filing': url => { opened.push(url.pathname.slice(-24, -4)); return new Response(url.pathname.includes('000042') ? eightK : String(SAMPLES['sec.filing'])); },
  };
  expect(await go('2026-12-11T12:07:00Z', secOnly('joined'), over)).toMatchObject({ done: 1 });
  expect(lists).toEqual([]);
  await companiesFrom('v2', '2027-01-02', 3);
  expect(await go('2027-01-04T12:07:00Z', secOnly('joined'), over)).toMatchObject({ done: 1 });
  expect([lists, opened]).toEqual([[3], [n(41), n(42), n(44)]]);
  expect(await rows("SELECT symbol, ref FROM intel_events")).toEqual([{ symbol: 'N3', ref: n(42) }]);
  await go('2027-01-05T12:07:00Z', secOnly('joined'), over);
  expect([lists, opened.length]).toEqual([[3, 3], 3]);
  await go('2027-01-19T12:07:00Z', secOnly('joined'), over);
  expect(lists).toHaveLength(2);
});

const spent = (n: number, endpoint: string, t: string): Promise<unknown> => DB.prepare("WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < ?1) INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT ?2 || n, 'sec', ?2, 'h', 200, 0, ?3 FROM k").bind(n, endpoint, t).run();
/** What an evening asks the SEC for when every share has a new report, and the list of companies is read as well. */
const EVENING_CALLS = 1 + (trading.universe.UNIVERSE_US + trading.universe.UNIVERSE_GLOBAL) * (1 + concepts.facts.reduce((n, f) => n + f['us-gaap'].length + f['ifrs-full'].length, 0));
test("the SEC's day is shared: the engine stops at its own share, and leaves the evening and a new list of names what they need", async () => {
  await company();
  const { sec: share } = settings, day = tradingLimits.sec.per_day;
  expect([EVENING_CALLS, BUILD_CALLS]).toEqual([3771, 287]); // as docs/36 and docs/40 say
  // Both together, whatever the engine has taken before the evening; and a build stops at the list's own part of the day.
  expect(day - share.before_evening).toBeGreaterThanOrEqual(EVENING_CALLS + BUILD_CALLS);
  expect(tradingLimits.sec.list_per_day - share.before_evening).toBeGreaterThanOrEqual(BUILD_CALLS);
  expect(share.after_evening).toBeLessThan(day);
  const morning = at('2026-12-30T10:07:00Z'), night = at('2026-12-30T23:07:00Z');
  expect([await roomAt(DB, morning), await roomAt(DB, at('2026-12-30T21:00:00Z')), await roomAt(DB, night)]).toEqual([600, 0, 600]);
  await spent(650, 'sec.concept', '2026-12-30T00:30:00.000Z');
  expect([await roomAt(DB, morning), await roomAt(DB, night)]).toEqual([50, 600]);
  await spent(4000, 'sec.submissions', '2026-12-30T21:30:00.000Z');
  expect([await roomAt(DB, morning), await roomAt(DB, night)]).toEqual([0, 250]);
  await spent(590, 'sec.filing', '2026-12-30T00:40:00.000Z');
  expect(await roomAt(DB, night)).toBe(0);
  expect(await go('2026-12-30T23:07:00Z', [{ ...secJob, slots: now => secSlots(now, 90) }], { 'sec.index_days': () => { throw new Error('nothing is asked'); } })).toMatchObject({ failed: 0 });
});

const built = (t: string): Promise<unknown> => DB.prepare("INSERT INTO job_runs (id, run_id, step, started_at, finished_at, ok, created_at) VALUES (?1, ?1, 'universe', ?2, ?2, 0, ?2)").bind(`universe-${t}`, t).run();
test('while a new list of names is being built the SEC is asked nothing, and nothing is written down; one that died is waited for an hour', async () => {
  await companiesFrom('v', '2026-01-01', ...ids(30));
  let asked = 0;
  const over: Partial<Record<Endpoint, FakeAnswer>> = { 'sec.recent': () => { asked++; return listOf(); } }, turnAt = async (t: string): Promise<[number, number]> => { await go(t, secOnly('lists'), over); return [asked, (await tries('sec')).length]; };
  await built('2026-12-30T15:30:00.000Z'); // the one before this one
  await spent(1, 'sec.tickers', '2026-12-30T15:50:00.000Z');
  await spent(60, 'sec.submissions', '2026-12-30T15:51:00.000Z');
  expect([await turnAt('2026-12-30T15:52:00Z'), await turnAt('2026-12-30T16:37:00Z')]).toEqual([[0, 0], [0, 0]]);
  expect(await turnAt('2026-12-30T16:52:00Z')).toEqual([30, 1]);
  // One that begins while the lists are read: what has begun is read to its end, and the next step waits. Once it has ended, by whatever end, the engine goes on.
  await emptied();
  asked = 0;
  over['sec.recent'] = async () => { if (++asked === 1) await spent(1, 'sec.tickers', '2026-12-31T15:52:00.000Z'); return listOf(); };
  expect(await turnAt('2026-12-31T15:52:00Z')).toEqual([25, 0]);
  await built('2026-12-31T15:58:00.000Z');
  expect(await turnAt('2026-12-31T16:07:00Z')).toEqual([55, 1]);
});

test('the economy: every office is a source of its own, a figure is one row, and a second look the same day adds nothing', async () => {
  await DB.prepare("INSERT INTO economic_events (id, event_key, title, event_date, time_london, source, fetched_at) VALUES ('e1', 'us_cpi', 'US inflation', '2027-01-13', '13:30', 'fred', '2026-12-29T21:20:00.000Z'), ('e2', 'us_gdp', 'US growth', '2027-01-28', '13:30', 'fred', '2026-12-29T21:20:00.000Z')").run();
  const zero = { status: 'REQUEST_NOT_PROCESSED', Results: {} };
  expect(await go('2026-12-30T10:07:00Z', macroJobs, { 'bls.series': () => Response.json(zero) })).toMatchObject({ done: 5, failed: 1 });
  expect((await rows('SELECT source, ok FROM intel_fetches ORDER BY source')).map(r => `${String(r.source)} ${String(r.ok)}`)).toEqual(['bea 1', 'bls 0', 'fear_greed 1', 'fed 1', 'fred 1', 'treasury 1']);
  expect(await rows('SELECT name, day, value FROM intel_moods ORDER BY day')).toEqual([{ name: 'fear_greed', day: '2026-12-30', value: 24 }, { name: 'fear_greed', day: '2026-12-31', value: 30 }]);
  expect(await rows("SELECT series, period, value, at FROM intel_macro WHERE source = 'bea' AND state = 'out'")).toEqual([{ series: 'us_gdp', period: 'Q3 2026', value: '2.1', at: '2026-12-23T13:30:00.000Z' }]);
  const ahead = await daysAheadAsOf(DB, '2026-12-30T12:00:00.000Z');
  expect(ahead.filter(d => d.source !== 'fed').map(d => [d.source, d.series, d.at])).toEqual([['fred', 'us_cpi', '2027-01-13T13:30:00.000Z'], ['bea', 'us_gdp', '2027-01-28T13:30:00.000Z']]);
  expect(ahead.find(d => d.source === 'fed')).toMatchObject({ series: 'fed_decision', title: 'US interest rate decision' });
  const before = await rows('SELECT id FROM intel_macro'), moved = String(SAMPLES['bea.releases']).replace('January 28, 2027', 'February 4, 2027');
  await go('2026-12-30T15:22:00Z', macroJobs, { 'bls.series': () => Response.json(zero) });
  expect(await rows('SELECT id FROM intel_macro')).toEqual(before);
  // A day that is moved is gone from the newest answer, and still there for whoever asks what was known before.
  await go('2026-12-30T19:37:00Z', macroJobs, { 'bea.releases': () => new Response(moved) });
  const bea = async (t: string): Promise<string[]> => (await daysAheadAsOf(DB, t)).filter(d => d.source === 'bea').map(d => d.period);
  expect([await bea('2026-12-30T19:00:00.000Z'), await bea('2026-12-30T20:00:00.000Z')]).toEqual([['2027-01-28'], ['2027-02-04']]);
});

const months = (data: object[]): FakeAnswer => url => Response.json({ status: 'REQUEST_SUCCEEDED', Results: { series: [{ seriesID: url.pathname.split('/').at(-1), data }] } });
const NO_SERVICE: FakeAnswer = () => new Response('<html><title>Scheduled maintenance</title></html>');
test.each<[string, Endpoint, FakeAnswer]>([
  ['fear_greed', 'alternative.fear_greed', () => Response.json({ data: [] })], ['treasury', 'treasury.yields', NO_SERVICE], ['fed', 'fed.releases', NO_SERVICE], ['bls', 'bls.series', months([])], ['bea', 'bea.releases', NO_SERVICE],
])('an empty answer of %s is a failure that is asked again, and no reading', async (source, endpoint, answer) => {
  const only = macroJobs.filter(j => j.source === source);
  expect(await go('2026-12-30T10:07:00Z', only, { [endpoint]: answer })).toMatchObject({ done: 0, failed: 1 });
  expect(await tries(source)).toMatchObject([{ ok: 0, note: 'an answer with nothing in it' }]);
  await go('2026-12-30T10:37:00Z', only, { [endpoint]: answer });
  expect(await tries(source)).toHaveLength(2);
});
test("the BLS is first asked at 00:07 in New York, and a refusal says that it was its daily threshold, in our own words", async () => {
  const only = macroJobs.filter(j => j.source === 'bls');
  let asked = 0, message = ['Request could not be serviced, as the daily threshold for total number of requests allocated to the user has been reached. Ask somebody else.'];
  const over: Partial<Record<Endpoint, FakeAnswer>> = { 'bls.series': () => { asked++; return Response.json({ status: 'REQUEST_NOT_PROCESSED', message, Results: {} }); } };
  expect(await go('2026-12-30T05:07:00Z', only, over)).toMatchObject({ failed: 1 });
  expect([asked, await tries('bls')]).toEqual([1, [{ slot: '2026-12-30T00:05 New York', ok: 0, items: 0, kept: 0, note: 'the BLS answers no more today: its daily threshold for the address we share is reached' }]]);
  message = ['Something else.'];
  await go('2026-12-30T05:22:30Z', only, over);
  expect((await tries('bls'))[1]).toMatchObject({ note: 'bls.series refused (200)' });
  // It answers at the next try: that was the day's one reading, until midnight there.
  over['bls.series'] = url => { asked++; return months([{ year: '2026', period: 'M11', value: '4.6' }, { year: '2026', period: 'M10', value: '4.5' }, { year: '2025', period: 'M11', value: '4.2' }])(url); };
  expect(await go('2026-12-30T06:07:00Z', only, over)).toMatchObject({ done: 1 });
  asked = 0;
  for (const t of ['2026-12-30T07:22:00Z', '2026-12-30T15:22:00Z', '2026-12-30T19:37:00Z', '2026-12-31T04:52:00Z']) await go(t, only, over);
  expect(asked).toBe(0);
  await go('2026-12-31T05:07:00Z', only, over);
  expect(asked).toBe(3);
});
test('one of the three figures of the BLS that is empty is said, and the others are kept', async () => {
  const over = { 'bls.series': (url: URL) => (url.pathname.endsWith('CUUR0000SA0') ? months([]) : months([{ year: '2026', period: 'M11', value: '4.6' }, { year: '2026', period: 'M10', value: '4.5' }]))(url) } as Partial<Record<Endpoint, FakeAnswer>>;
  expect(await go('2026-12-30T10:07:00Z', macroJobs.filter(j => j.source === 'bls'), over)).toMatchObject({ done: 1 });
  expect(await tries('bls')).toMatchObject([{ ok: 1, items: 3, note: 'nothing came for us_cpi' }]);
});

test('the 30 days before are read an hour at a time, the newest first, with the evening left out, and only once', async () => {
  const zip = await zipOf('x.csv', [gkgLine('20261230101500', 0)]), m = byName({}), clock = clockAt('2026-12-30T20:20:00Z'), steps = stepsOn(clock), asked: string[] = [];
  const env = makeEnv(), transport = fakeProviders({ 'gdelt.gkg': url => { asked.push(url.pathname.slice(9, 23)); return new Response(zip.slice()); } });
  // One hour of the past was read before; each step takes ten minutes here, so that the evening comes in between.
  const slow: Steps = { ...steps, do: async (name, work) => { await clock.sleep(10 * 60_000); return steps.do(name, work); } };
  expect(await pastIsDue(DB, clock.now())).toBe(1);
  let calls = 0;
  const some: Steps = { ...slow, do: async (name, work) => { if (++calls > 8) throw new Error('cut off'); return slow.do(name, work); } };
  await expect(readPast({ env, steps: some, clock, matcher: m, transport }, 1)).rejects.toThrow('cut off');
  expect(asked.slice(0, 5)).toEqual(['20261229203000', '20261229201500', '20261229200000', '20261229194500', '20261229193000']);
  expect(steps.slept).toHaveLength(1);
  expect(steps.slept[0]! / HOUR).toBeGreaterThan(1.5);
  // A second try reads none of them again.
  const first = asked.length;
  const again = stepsOn(clock);
  await turnTo(clock, '2026-12-31T00:00:00Z');
  expect(await readPast({ env, steps: again, clock, matcher: m, transport }, 1)).toEqual({ files: 2880 - first });
  expect(new Set(asked).size).toBe(asked.length);
  expect(asked.length).toBeGreaterThan(first);
  expect(again.names.length).toBeLessThan(800); // of the 10,000 a Workflow may have
  expect(await pastIsDue(DB, clock.now())).toBeNull();
  expect((await tries('gdelt')).filter(t => t.slot === PAST)).toEqual([{ slot: PAST, ok: 1, items: 0, kept: 0, note: null }]);
}, 120_000);
const turnTo = async (clock: ReturnType<typeof clockAt>, t: string): Promise<void> => clock.sleep(Math.max(0, at(t) - clock.now()));

test('when GDELT gives nothing for hours of files, the past is left for another time', async () => {
  const clock = clockAt('2026-12-30T10:00:00Z'), m = byName({});
  expect(await readPast({ env: makeEnv(), steps: stepsOn(clock), clock, matcher: m, transport: fakeProviders({ 'gdelt.gkg': () => new Response('', { status: 503 }) }) }, 1)).toEqual({ files: 8 });
  expect([await pastIsDue(DB, clock.now()), await pastIsDue(DB, clock.now() + 16 * 60_000)]).toEqual([null, 2]);
});

test('the past is not done while a file failed for another reason than that there is none, and only what is missing is asked for again', async () => {
  const clock = clockAt('2026-12-30T10:00:00Z'), m = byName({}), zip = await zipOf('x.csv', [gkgLine('20261230101500', 0)]), all = quarters(clock.now() - 24 * HOUR, 720).map(s => s.id), [none, busy, broken] = [all[2000]!, all[1000]!, all[500]!];
  await DB.prepare("INSERT INTO intel_fetches (id, source, slot, ok, started_at, finished_at) SELECT value, 'gdelt', value, 1, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z' FROM json_each(?)").bind(JSON.stringify(all.filter(s => ![none, busy, broken].includes(s)))).run();
  const asked: string[] = [], over = (well: boolean): Partial<Record<Endpoint, FakeAnswer>> => ({ 'gdelt.gkg': url => {
    const stamp = url.pathname.slice(9, 23);
    asked.push(stamp);
    if (stamp === none) return new Response('', { status: 404 });
    if (well) return new Response(zip.slice());
    return stamp === busy ? new Response('', { status: 503 }) : new Response(new ReadableStream({ start(c) { c.enqueue(zip.slice(0, 60)); c.error(new Error('Network connection lost.')); } }));
  } });
  expect(await readPast({ env: makeEnv(), steps: stepsOn(clock), clock, matcher: m, transport: fakeProviders(over(false)) }, 1)).toEqual({ files: 3 });
  expect(asked).toEqual([none, ...Array<string>(4).fill(busy), ...Array<string>(4).fill(broken)]);
  expect((await tries('gdelt')).filter(t => t.ok === 0)).toMatchObject([{ slot: PAST, note: '2 files did not come' }, { slot: busy, note: 'gdelt.gkg failing (503)' }, { slot: none, note: 'gdelt.gkg refused (404)' }, { slot: broken, note: 'gdelt.gkg failing' }]);
  await clock.sleep(16 * 60_000);
  expect(await pastIsDue(DB, clock.now())).toBe(2);
  asked.length = 0;
  expect(await readPast({ env: makeEnv(), steps: stepsOn(clock), clock, matcher: m, transport: fakeProviders(over(true)) }, 2)).toEqual({ files: 3 });
  expect(asked).toEqual(['20261229101500', busy, broken]); // the 30 days have moved on by one file
  expect(await pastIsDue(DB, clock.now() + 24 * HOUR)).toBeNull();
});

test('a file of the past that comes and can never be read is tried three times, and then the past is done', async () => {
  const clock = clockAt('2026-12-30T10:00:00Z'), at30 = quarters(clock.now() - 24 * HOUR, 720).map(s => s.id), odd = at30[1500]!, zip = await zipOf('x.csv', [gkgLine('20261230101500', 0)]);
  await DB.prepare("INSERT INTO intel_fetches (id, source, slot, ok, started_at, finished_at) SELECT value, 'gdelt', value, 1, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z' FROM json_each(?)").bind(JSON.stringify(at30.filter(s => s !== odd))).run();
  let asked = 0;
  const past = (number: number): Promise<{ files: number }> => readPast({ env: makeEnv(), steps: stepsOn(clock), clock, matcher: byName({}), transport: fakeProviders({ 'gdelt.gkg': url => { if (!url.pathname.includes(odd)) return new Response(zip.slice()); asked++; return new Response('<html>Sorry</html>'.repeat(5)); } }) }, number);
  for (const [number, next] of [[1, 2], [2, 3], [3, null]] as const) {
    await past(number);
    expect([asked, await pastIsDue(DB, clock.now() + 6 * HOUR)]).toEqual([number, next]);
  }
  await past(4);
  expect(asked).toBe(3);
});

test('a source that gives no answer is asked for one thing a turn, so that the ones after it have their time', async () => {
  const gdelt = jobsOf(byName({})).filter(j => j.source === 'gdelt'), after = job('after', w => w.step('x', async () => fine)), over: Partial<Record<Endpoint, FakeAnswer>> = { 'gdelt.gkg': () => new Response('', { status: 503 }) };
  const first = await go('2026-12-30T10:22:00Z', [...gdelt, after], over);
  expect([first.done, first.failed, (await tries('gdelt')).map(t => t.slot)]).toEqual([1, 1, ['20261229103000']]);
  expect(first.clock.now() - at('2026-12-30T10:22:00Z')).toBeLessThan(3 * 60_000);
  await go('2026-12-30T10:37:30Z', gdelt, over);
  expect((await tries('gdelt')).map(t => t.slot)).toEqual(['20261229103000', '20261229104500']);
});

test('the cron starts a turn on live data, once each quarter, and none in the evening', async () => {
  const ids: string[] = [], REPLAY = { create: async ({ id }: { id: string }) => { if (ids.includes(id)) throw new Error('taken'); ids.push(id); }, get: async () => ({}) } as unknown as NonNullable<Env['REPLAY']>, live = makeEnv({ DATA_SOURCE: 'live', REPLAY });
  expect([await startIntel(live, at('2026-12-30T10:22:00Z')), await startIntel(live, at('2026-12-30T10:22:00Z')), await startIntel(live, at('2026-12-30T20:52:00Z')), await startIntel(makeEnv({ REPLAY }), at('2026-12-30T10:37:00Z')), await startIntel(makeEnv({ DATA_SOURCE: 'live' }), at('2026-12-30T10:37:00Z'))]).toEqual(['started', 'exists', 'not now', 'off', 'off']);
  expect(ids).toEqual(['intel-20261230102200']);
});

test('a try at the past that was cut off is written down with a line in the log, so that the next one can begin; one at work is left alone', async () => {
  const lines: string[] = [], said = vi.spyOn(console, 'error').mockImplementation((line: string) => { lines.push(line); });
  const begin = async (status: string | null): Promise<unknown> => {
    const REPLAY = { create: async () => { throw new Error('taken'); }, get: async () => { if (!status) throw new Error('none'); return { status: async () => ({ status }) }; } } as unknown as NonNullable<Env['REPLAY']>;
    await startPast(makeEnv({ REPLAY }), 1, '2026-12-30');
    return [lines.splice(0).map(l => (JSON.parse(l) as { note?: string; error?: string }).note ?? 'an error'), (await tries('gdelt')).map(t => [t.slot, t.ok, t.note])];
  };
  try {
    expect(await begin('running')).toEqual([[], []]);
    expect(await begin(null)).toEqual([['an error'], []]); // it could not begin at all
    expect(await begin('errored')).toEqual([['it was cut off before its end'], [[PAST, 0, 'it was cut off']]]);
  } finally { said.mockRestore(); }
  expect(await pastIsDue(DB, Date.now() + 16 * 60_000)).toBe(isQuiet(Date.now() + 16 * 60_000) ? null : 2);
});

test('a turn in the real runtime ends well when nothing is due', async () => {
  await using instance = await introspectWorkflowInstance(bindings.REPLAY, 'intel-20261230102200');
  // Not null: a step that is said to give null runs for real, and would begin the past.
  await instance.modify(async m => { await m.mockStepResult({ name: PAST }, 1); await m.mockStepResult({ name: 'what is due' }, { at: Date.now(), due: [] }); });
  await bindings.REPLAY.create({ id: 'intel-20261230102200', params: { londonDate: '2026-12-30' } });
  await instance.waitForStatus('complete');
  expect(await instance.getOutput()).toEqual({ done: 0, failed: 0 });
  expect(await rows('SELECT provider FROM raw_fetches')).toEqual([]);
});

test('INT-004: the engine writes only its own tables, and the evening run knows nothing of it', () => {
  const code = (globbed: Record<string, string>): string => Object.values(globbed).join('\n'), written = (text: string): string[] => [...new Set([...text.matchAll(/\b(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM|REPLACE INTO)\s+([a-z_]+)/g)].map(m => m[1]!))].sort();
  const engine = code(import.meta.glob<string>('../../src/{intel/**/*,storage/intel}.ts', { query: '?raw', import: 'default', eager: true }));
  // And what its calls to the model cost, in the day's one ledger, each under an id that begins with "intel:" (analyst/budget.ts).
  expect(written(engine).filter(t => !t.startsWith('intel_'))).toEqual(['ai_spend']);
  expect(engine).not.toMatch(/OR REPLACE|REPLACE INTO/i); // a guard against a change does not see a row that takes another's place
  expect(written(engine)).toEqual(expect.arrayContaining(['intel_articles', 'intel_events', 'intel_fetches', 'intel_insiders', 'intel_macro', 'intel_mentions', 'intel_moods']));
  const evening = code(import.meta.glob<string>('../../src/{run,pipeline,agents,broker}/**/*.ts', { query: '?raw', import: 'default', eager: true }));
  expect(evening).not.toMatch(/intel_[a-z]+\b|config\/intel|\/intel\//);
});
