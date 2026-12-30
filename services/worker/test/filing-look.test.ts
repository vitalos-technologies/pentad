// ADR-024: a company's filings, read again before a buy, and what is known of them. Every answer is written by hand.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import words from '../../../config/filing-items.json';
import { sec } from '../../../config/providers.json';
import { ProviderClient } from '../src/providers/client.ts';
import { fakeProviders, type FakeAnswer } from '../src/providers/fake.ts';
import { FilingLook, eventWords } from '../src/run/filing-look.ts';
import { addFilingRead, addFilings, eventFilingsAsOf, filingsAsOf } from '../src/storage/company.ts';
import { makeEnv } from './helpers.ts';

const DB = bindings.DB, START = '2026-12-29T22:00:00.000Z', EVENING = '2026-12-29T21:25:00.000Z';
beforeEach(async () => { await DB.batch(['sec_filings', 'list_reads', 'raw_fetches'].map(t => DB.prepare(`DELETE FROM ${t}`))); });
const filed = (n: number, items: string, at: string): object => ({ form: '8-K', items, accessionNumber: `0000000001-26-0000${10 + n}`, acceptanceDateTime: at, filingDate: at.slice(0, 10), reportDate: '', primaryDocument: 'a.htm', primaryDocDescription: '8-K' });
const answer = (...rows: object[]): Response => Response.json({ filings: { recent: Object.fromEntries(['form', 'items', 'accessionNumber', 'acceptanceDateTime', 'filingDate', 'reportDate', 'primaryDocument', 'primaryDocDescription'].map(k => [k, rows.map(r => (r as Record<string, unknown>)[k])])) } });
const OLD = filed(0, '8.01', '2026-12-01T12:00:00.000Z'), NEW = filed(1, '4.02,9.01', '2026-12-29T21:50:00.000Z');
const stored = { symbol: 'AAA', cik: '0000000001', accession: '0000000001-26-000010', form: '8-K', filedAt: '2026-12-01T12:00:00.000Z', period: null, title: null, url: 'https://s.example/1', items: '8.01', rawId: 'r', fetchedAt: EVENING };
const evening = async (): Promise<void> => { await addFilings(DB, [stored]); await addFilingRead(DB, 'AAA', '8-K', stored); };
const look = (submissions: FakeAnswer): { look: FilingLook; asked: URL[]; pass: (ms: number) => void } => {
  let now = Date.parse(START);
  const asked: URL[] = [], fake = fakeProviders({ 'sec.submissions': submissions }), clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  return { asked, pass: ms => { now += ms; }, look: new FilingLook(makeEnv(), () => new ProviderClient(makeEnv(), { clock, random: () => 0, transport: r => { asked.push(new URL(r.url)); return fake(r); } }), clock.now) };
};
const brief = (e: Awaited<ReturnType<FilingLook['of']>>): unknown => e && [e.files, e.readAt, e.filings.map(f => f.items)];

test('an 8-K that came after the evening is seen, and SEC is asked once a minute at most', async () => {
  await evening();
  const { look: l, asked, pass } = look(() => answer(NEW, OLD));
  expect(brief(await l.of('AAA'))).toEqual(['8-K', START, [['4.02', '9.01'], ['8.01']]]);
  await l.of('AAA'); expect(asked).toHaveLength(1);
  pass(60_000); await l.of('AAA'); expect(asked).toHaveLength(2);
});
test('when SEC does not answer, what the evening read stands with its own time, and the failure is on record', async () => {
  await evening();
  expect(brief(await look(() => new Response('', { status: 403 })).look.of('AAA'))).toEqual(['8-K', EVENING, [['8.01']]]);
  expect(await DB.prepare("SELECT note FROM job_runs WHERE run_id = 'filings-2026-12-29T22' AND note LIKE '%refused%'").first('note')).toBe('sec.submissions refused (403)');
});
test.each<[string, object]>([['no number', { items: '' }], ['an odd number', { items: '4.02;9.01' }], ['no time', { acceptanceDateTime: 'x' }]])('SEC answers with a new 8-K that has %s: that is what stands, also when asked again within the minute or when SEC then fails', async (_, odd) => {
  await evening();
  let down = false;
  const { look: l, asked, pass } = look(() => (down ? new Response('', { status: 403 }) : answer({ ...NEW, ...odd }, OLD)));
  const unknown = (at: string): unknown => ['AAA', at, null], of = async (): Promise<unknown> => { const e = await l.of('AAA'); return ['AAA', e?.readAt, e?.files]; };
  expect([await of(), await of(), asked.length]).toEqual([unknown(START), unknown(START), 1]);
  down = true; pass(60_000);
  expect([await of(), asked.length]).toEqual([unknown(START), 2]);
  down = false; pass(60_000);
  expect(await of()).toEqual(unknown('2026-12-29T22:02:00.000Z'));
});
test('two questions at once are one to SEC, and both wait for its answer', async () => {
  await evening();
  const { look: l, asked } = look(() => answer(NEW, OLD)), [one, two] = await Promise.all([l.of('AAA'), l.of('AAA')]);
  expect([brief(one), two, asked.length]).toEqual([['8-K', START, [['4.02', '9.01'], ['8.01']]], one, 1]);
});
test('a look that breaks is no answer, and it is asked again at once', async () => {
  await evening();
  let broken = true;
  const client = (): ProviderClient => { if (broken) throw new Error('down'); return new ProviderClient(makeEnv(), { transport: fakeProviders({ 'sec.submissions': () => answer(NEW, OLD) }), clock: { now: () => Date.parse(START), sleep: async () => undefined } }); };
  const l = new FilingLook(makeEnv(), client, () => Date.parse(START));
  await expect(l.of('AAA')).rejects.toThrow('down');
  broken = false;
  expect(brief(await l.of('AAA'))).toEqual(['8-K', START, [['4.02', '9.01'], ['8.01']]]);
});
test('a look takes none of the calls that are kept for the evening run', async () => {
  await evening();
  await DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < ?) SELECT 'look' || n, 'sec', 'sec.submissions', 'x', 200, 0, '2026-12-29T07:00:00.000Z' FROM k").bind(sec.list_per_day).run();
  const { look: l, asked } = look(() => answer(NEW, OLD));
  expect([brief(await l.of('AAA')), asked.length]).toEqual([['8-K', EVENING, [['8.01']]], 0]);
});
test('a name whose list was never read is not known, and "nothing found" is something else', async () => {
  const { look: l, asked } = look(() => answer());
  expect([await l.of('AAA'), asked.length]).toEqual([null, 0]); // its company id is not known either
  await addFilingRead(DB, 'BBB', '8-K', stored);
  expect((await eventFilingsAsOf(DB, ['AAA', 'BBB'], '2026-01-01T00:00:00Z', START))).toEqual(new Map([['BBB', { files: '8-K', readAt: EVENING, filings: [] }]]));
});
test('an 8-K without its numbers says that they are not known; other forms and older ones are not in the list', async () => {
  await addFilings(DB, [{ ...stored, items: null }, { ...stored, accession: 'q', form: '10-Q', items: null }, { ...stored, accession: 'old', filedAt: '2025-01-01T00:00:00.000Z' }]);
  await addFilingRead(DB, 'AAA', '8-K', stored);
  expect((await eventFilingsAsOf(DB, ['AAA'], '2025-12-01T00:00:00Z', START)).get('AAA')!.filings).toEqual([{ accession: stored.accession, form: '8-K', items: null, filedAt: stored.filedAt }]);
});
test('an 8-K whose numbers SEC gives later is known from then on, and until then nothing is known', async () => {
  await evening();
  let late = filed(1, '', '2026-12-29T21:50:00.000Z');
  const { look: l, pass } = look(() => answer(late, OLD));
  expect((await l.of('AAA'))!.files).toBe(null);
  late = NEW; pass(60_000);
  expect(brief(await l.of('AAA'))).toEqual(['8-K', '2026-12-29T22:01:00.000Z', [['4.02', '9.01'], ['8.01']]]);
});
test('a renamed share has the 8-Ks of its old name; while they are not found under the new one its list does not count as read', async () => {
  await evening();
  const of = async (): Promise<unknown> => brief((await eventFilingsAsOf(DB, ['NEW'], '2026-01-01T00:00:00Z', START)).get('NEW') ?? null), had = { ...stored, symbol: 'NEW' };
  await addFilings(DB, [had]); await addFilingRead(DB, 'NEW', '8-K', stored, [had]);
  expect(await of()).toEqual([null, EVENING, []]);
  await addFilings(DB, [{ ...had, accession: 'q', form: '10-Q', items: null }]); await addFilingRead(DB, 'NEW', '8-K', stored, [had]);
  expect(await of()).toEqual(['8-K', EVENING, [['8.01']]]);
  await addFilingRead(DB, 'NEW', '8-K', { ...stored, fetchedAt: START }, [{ ...had, items: '4.02' }]); // SEC says other numbers than are stored
  expect(await of()).toEqual([null, START, [['8.01']]]);
});
test('an amended 8-K counts for its numbers, and so does one under a name of its own; the amended one is no filing on the sheet', async () => {
  await evening();
  const { look: l } = look(() => answer({ ...NEW, form: '8-K/A' }, { ...filed(2, '1.03', '2026-12-29T21:40:00.000Z'), form: '8-K12B' }, OLD));
  expect((await l.of('AAA'))!.filings.map(f => [f.form, f.items])).toEqual([['8-K/A', ['4.02', '9.01']], ['8-K', ['1.03']], ['8-K', ['8.01']]]);
  expect((await filingsAsOf(DB, ['AAA'], '2026-01-01T00:00:00Z', '2026-12-30T00:00:00Z')).map(f => f.form)).toEqual(['8-K', '8-K']);
});
test('the numbers have fixed words of ours, and one that is not known is shown as its number', () => {
  expect(eventWords(['4.02', '9.99'])).toEqual(['earlier accounts that can no longer be relied on', 'item 9.99']);
  expect(Object.keys(words.items).every(k => /^[1-9]\.\d{2}$/.test(k))).toBe(true);
});
