// INT-002, INT-003, INT-004: when the engine's own work is done, in which order, and that one part that fails stops no other. Every name is invented.
import './all-on.ts';
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { fakeModel } from '../../src/agents/fake-model.ts';
import { ModelFailure, type Model } from '../../src/agents/model.ts';
import { LISTS } from '../../src/intel/analyst/answer.ts';
import type { AnalystDeps } from '../../src/intel/analyst/job-analyst.ts';
import { linksOf } from '../../src/intel/links.ts';
import { afterEvening, lookJobs, thisHour } from '../../src/intel/look.ts';
import { jobsOf, turn } from '../../src/intel/run.ts';
import type { Steps } from '../../src/run/daily.ts';
import { makeEnv } from '../helpers.ts';
import { emptied } from './made.ts';

const DB = bindings.DB, at = (t: string): number => Date.parse(t);
const never = (): AnalystDeps => ({ model: () => { throw new Error('no model is asked in this test'); }, models: { research: 'r', manager: 'm' }, linksOf });
const go = async (when: string, deps: () => AnalystDeps = never): Promise<{ done: number; failed: number; steps: string[] }> => {
  let now = at(when); const steps: string[] = [];
  const s: Steps = { do: async (name, work) => { steps.push(name); now += 1000; return JSON.parse(JSON.stringify((await work()) ?? null)) as Awaited<ReturnType<typeof work>>; }, sleep: async () => {} };
  return { ...await turn({ env: makeEnv(), steps: s, clock: { now: () => now, sleep: async () => {} }, jobs: lookJobs(deps) }), steps: steps.filter(n => !n.endsWith('written down')) };
};
const slots = async (): Promise<string[]> => (await DB.prepare('SELECT source, slot, ok FROM intel_fetches ORDER BY started_at, rowid').all<{ source: string; slot: string; ok: number }>()).results.map(r => `${r.source} ${r.slot} ${r.ok}`);

beforeEach(() => emptied('universe_members', 'economic_events'));

test('once an hour, and once after an evening', () => {
  expect(thisHour(at('2026-12-30T10:52:00Z'))).toEqual([{ id: '2026-12-30T10', due: at('2026-12-30T10:00:00Z'), until: at('2026-12-30T11:00:00Z') }]);
  const night = afterEvening('23:00'), open = (t: string): string[] => night(at(t)).filter(s => s.due <= at(t) && at(t) < s.until).map(s => s.id);
  expect(['2026-12-30T22:59:00Z', '2026-12-30T23:07:00Z', '2026-12-31T00:07:00Z', '2026-12-31T20:37:00Z', '2026-12-31T20:45:00Z'].map(open)).toEqual([[], ['2026-12-30'], ['2026-12-30'], ['2026-12-30'], []]);
  expect(night(at('2027-07-01T22:07:00Z')).map(s => new Date(s.due).toISOString())).toContain('2027-07-01T22:00:00.000Z'); // 23:00 in London, in summer
});

test('what works on what was read comes after every source, and each part is written down once for its hour', async () => {
  const all = jobsOf().map(j => j.source).filter(s => !s.startsWith('notices:')); // what offices publish feeds none of it and comes last of all
  expect(all.slice(-5)).toEqual(['readings', 'portfolios', 'analyst', 'brief', 'alerts']);
  const first = await go('2026-12-30T10:07:00Z');
  expect(first).toMatchObject({ done: 4, failed: 0 }); // nothing is known about the market, so the brief waits and isn't written down
  expect(await slots()).toEqual(['readings 2026-12-30T10 1', 'portfolios 2026-12-29 1', 'analyst 2026-12-30T10 1', 'alerts 2026-12-30T10 1']);
  expect(await go('2026-12-30T10:22:00Z')).toMatchObject({ done: 0, failed: 0 });
  expect(await go('2026-12-30T11:07:00Z')).toMatchObject({ done: 3, failed: 0 }); // the evening's was done
});

test('one part that breaks stops no other, and is tried again in the same hour', async () => {
  await DB.exec('ALTER TABLE intel_readings RENAME TO away');
  const broken = await go('2026-12-30T10:07:00Z');
  await DB.exec('ALTER TABLE away RENAME TO intel_readings');
  expect(broken.failed).toBeGreaterThan(0);
  expect(await slots()).toEqual(expect.arrayContaining(['portfolios 2026-12-29 1']));
  const again = await go('2026-12-30T10:37:00Z');
  expect(again).toMatchObject({ failed: 0 });
  expect((await slots()).filter(s => s.endsWith(' 1'))).toHaveLength(4);
});

test('nothing of it begins in the time of the evening run', async () => {
  expect(await go('2026-12-30T21:07:00Z')).toMatchObject({ done: 0, failed: 0 });
  expect(await slots()).toEqual([]);
});

const market = (at: string): Promise<unknown> => DB.prepare("INSERT INTO intel_readings (id, subject, reading, value, freshness, parts, evidence, sum_version, as_of, created_at) VALUES (?1, 'market', 'overall', 12, 'recent', '[]', '[]', 't', ?2, ?2)").bind(`m${at}`, at).run();
const briefs = async (): Promise<string[]> => (await DB.prepare("SELECT id, outcome FROM intel_reports WHERE subject = 'market' ORDER BY rowid").all<{ id: string; outcome: string }>()).results.map(r => `${r.id} ${r.outcome}`);
const answering = (model: Model) => (): AnalystDeps => ({ linksOf, model, models: { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, clock: { now: () => 0, sleep: async () => {} } });
const works = answering(fakeModel(() => ({ ...Object.fromEntries(LISTS.map(l => [l, []])), summary: [{ kind: 'worked_out', text: 'The overall reading of the whole market is +12.', items: ['R1'] }] }))), down = answering(() => Promise.reject(new ModelFailure('overloaded')));
const ofTheBrief = async (): Promise<string[]> => (await slots()).filter(s => s.startsWith('brief'));

test('a brief that failed is a try that failed: the next ones come in the same evening, after longer and longer', async () => {
  await market('2053-01-10T20:00:00.000Z');
  expect(await go('2053-01-10T23:22:00Z', down)).toMatchObject({ failed: 1 });
  await go('2053-01-10T23:30:00Z', works); // too soon
  expect([await briefs(), await ofTheBrief()]).toEqual([['2053-01-10-market error'], ['brief 2053-01-10 0']]);
  expect(await go('2053-01-10T23:52:00Z', down)).toMatchObject({ failed: 1 });
  await go('2053-01-11T00:37:00Z', works); // after midnight, and still that evening's
  expect([await briefs(), await ofTheBrief()]).toEqual([['2053-01-10-market error', '2053-01-10-market-2 error', '2053-01-10-market-3 ok'], ['brief 2053-01-10 0', 'brief 2053-01-10 0', 'brief 2053-01-10 1']]);
  await go('2053-01-11T03:07:00Z', works);
  expect(await briefs()).toHaveLength(3);
});
test('a first turn after midnight writes the brief of the evening before, and one without money is taken up on the new day', async () => {
  await market('2053-02-10T20:00:00.000Z');
  await go('2053-02-11T00:07:00Z', works);
  expect([await briefs(), await ofTheBrief()]).toEqual([['2053-02-10-market ok'], ['brief 2053-02-10 1']]);
  await DB.prepare("INSERT INTO ai_spend (id, london_date, model, reserved_micro, created_at) VALUES ('intel:gone', '2053-02-11', 'm', 2000000, 'x')").run();
  await market('2053-02-11T20:00:00.000Z');
  await go('2053-02-11T23:22:00Z', works);
  expect(await ofTheBrief()).toEqual(['brief 2053-02-10 1']);
  await go('2053-02-12T00:07:00Z', works);
  expect([(await briefs()).at(-1), await ofTheBrief()]).toEqual(['2053-02-11-market ok', ['brief 2053-02-10 1', 'brief 2053-02-11 1']]);
});
