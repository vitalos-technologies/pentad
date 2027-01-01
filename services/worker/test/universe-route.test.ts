// The Owner's word on a list of names that waits (ENG-005, ENG-006, ADR-019): only the newest, only as it was built, and only so many builds a day.
import { env as bindings } from 'cloudflare:workers';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { sec } from '../../../config/providers.json';
import { WaitingList } from '@pentad/shared/schemas';
import type { Env } from '../src/env.ts';
import { BUILD_CALLS, buildFits } from '../src/run/build-universe.ts';
import { keepWaiting, type Waiting } from '../src/run/let-in.ts';
import type { Member } from '../src/run/universe.ts';
import { membersOfVersion } from '../src/storage/members.ts';
import { recordJob } from '../src/run/record.ts';
import { duePushes } from '../src/storage/push.ts';
import { openMembers, saveUniverse, versionOn } from '../src/storage/universe.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, RAW = bindings.RAW, ORIGIN = 'https://pentad-preview.example.workers.dev';
const TODAY = '2026-12-29', ago = (days: number): string => new Date(Date.parse(TODAY) - days * 86_400_000).toISOString().slice(0, 10);
let k = 0;
/** The build's workflow as Cloudflare would answer for it. */
let made: { id: string; params: unknown; status: string }[] = [], refuses = false;
const BUILD_UNIVERSE = {
  create: async ({ id, params }: { id: string; params: unknown }) => { if (refuses) throw new Error('no'); made.push({ id, params, status: 'running' }); },
  get: async (id: string) => { const one = made.find(m => m.id === id); if (!one) throw new Error('not found'); return { status: async () => ({ status: one.status }) }; },
} as unknown as NonNullable<Env['BUILD_UNIVERSE']>;
const live = (over: Partial<Env> = {}): Env => makeEnv({ DATA_SOURCE: 'live', BUILD_UNIVERSE, ...over });
const account = (): string => `ur${k}`;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${TODAY}T12:00:00Z`) }); vi.restoreAllMocks(); serveKeys(); k++; made = []; refuses = false;
  await DB.batch(['universe_members', 'accounts', 'notifications', 'idempotency_keys', 'watchlist_items', 'push_subscriptions'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await DB.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES (?, 'owner@example.invalid', '2026-01-01T00:00:00.000Z')").bind(account()).run();
  for (const o of (await RAW.list({ prefix: 'lists/' })).objects) await RAW.delete(o.key);
});

afterAll(() => { vi.useRealTimers(); });

const member = (symbol: string, rank = 1): Member => ({ symbol, name: `${symbol} Inc`, group: symbol.includes('/') ? 'crypto' : 'us', sector: 'Other', country: 'US', exchange: 'NYSE', marketCapUsd: null, rank, qtyStep: '1', priceStep: null, nameSource: 'alpaca' });
const inForce = async (...symbols: string[]): Promise<string> => (await saveUniverse(DB, ago(5), symbols.map(s => member(s)), `${ago(5)}T09:00:00.000Z`)).version;
const kept = async (symbols: string[], replaces: string | null, day = TODAY, dropped: Waiting['dropped'] = []): Promise<string> => {
  await new Promise(done => { setTimeout(done, 5); }); // R2 says when each was kept, to the millisecond
  return keepWaiting(RAW, { londonDate: day, rankBy: 'dollars_traded', replaces, members: symbols.map(s => member(s)), dropped });
};
const send = (path: string, body: unknown = {}, env = live()): Promise<Response> =>
  ask(`/api/universe/${path}`, { env, method: 'POST', origin: ORIGIN, headers: { origin: ORIGIN, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
const whole = async (env = live()): Promise<WaitingList> => WaitingList.parse(await (await ask('/api/universe/waiting', { env })).json());
const look = async (env = live()): Promise<WaitingList['waiting']> => (await whole(env)).waiting;
const code = async (r: Response): Promise<unknown> => [r.status, (await r.json<{ error?: { code: string } }>()).error?.code];
const names = async (): Promise<string[]> => (await openMembers(DB)).map(m => m.symbol);
const done = async (): Promise<{ action: string; subject_id: string; shown_json: string }[]> => (await DB.prepare('SELECT action, subject_id, shown_json FROM owner_actions WHERE account_id = ? ORDER BY rowid').bind(account()).all<{ action: string; subject_id: string; shown_json: string }>()).results;
const holds = (...symbols: string[]): Promise<unknown> => DB.prepare("INSERT INTO equity_snapshots (id, account_id, taken_at, reason, value_cents, cash_cents, invested_cents, positions_json, created_at) VALUES (?1, ?1, ?2, 'close', 1, 1, 0, ?3, ?2)").bind(account(), new Date().toISOString(), JSON.stringify(symbols.map(symbol => ({ symbol })))).run();

test('the screen gets what is decided: how many, who comes in, who goes out with the held first, and who was left out', async () => {
  const was = await inForce('AAA', 'BBB', 'CCC');
  expect(await look()).toBeNull();
  await holds('CCC');
  const name = await kept(['AAA', 'DDD', 'BTC/USD'], was, TODAY, [{ symbol: 'EEE', reason: 'no address at SEC' }, { symbol: 'FFF', reason: 'below the 2 largest' }]);
  expect(await look()).toEqual({
    name, built_on: TODAY, first: false, counts: { us: 2, global: 0, crypto: 1 },
    comes_in: [{ symbol: 'DDD', name: 'DDD Inc', group: 'us' }, { symbol: 'BTC/USD', name: 'BTC/USD Inc', group: 'crypto' }],
    goes_out: [{ symbol: 'CCC', name: 'CCC Inc', held: true }, { symbol: 'BBB', name: 'BBB Inc', held: false }],
    left_out: [{ reason: 'no address at SEC', symbols: ['EEE'] }], can_use: true,
  });
});

test('"use this list": it is in force, written down with what changed, and told to the phone although it was read in the app', async () => {
  const was = await inForce('AAA', 'BBB');
  await holds('BBB');
  await DB.prepare("INSERT INTO push_subscriptions (id, account_id, endpoint, p256dh, auth, proposal_alerts, created_at) VALUES (?1, ?1, 'https://push.example.invalid/1', 'p', 'a', 0, '2026-01-01T00:00:00.000Z')").bind(account()).run();
  const name = await kept(['AAA', 'DDD'], was), got = await send('let-in', { name });
  expect([got.status, WaitingList.parse(await got.json()).waiting, await names()]).toEqual([200, null, ['AAA', 'DDD']]);
  const [act, ...more] = await done();
  expect([act!.action, act!.subject_id, JSON.parse(act!.shown_json), more]).toEqual(['universe_let_in', name, { version: await versionOn(DB, TODAY), comes_in: ['DDD'], goes_out: ['BBB'], held: ['BBB'] }, []]);
  await DB.prepare("UPDATE notifications SET read_at = '2099-01-01T00:00:00.000Z'").run();
  const [push] = await duePushes(DB, new Date().toISOString());
  expect([push?.title, push?.body]).toEqual(['A new list of names is in use', expect.stringMatching(/^The list built on \d+ \w+: 1 in, 1 out, 1 of them held\. Not you\? Open Pentad and stop all trading\.$/)]);
  // Another tap on the same list changes nothing.
  expect(await code(await send('let-in', { name }))).toEqual([409, 'no_list']);
  expect([(await done()).length, await DB.prepare('SELECT COUNT(*) AS n FROM notifications').first('n')]).toEqual([1, 1]);
});

test('the very first list fills an empty universe, and every name comes in', async () => {
  const name = await kept(['AAA', 'DDD'], null);
  expect(await look()).toMatchObject({ first: true, goes_out: [], comes_in: [{ symbol: 'AAA' }, { symbol: 'DDD' }] });
  expect((await send('let-in', { name })).status).toBe(200);
  expect(await names()).toEqual(['AAA', 'DDD']);
});

test('two taps at the same moment are one change and one line', async () => {
  const name = await kept(['AAA', 'DDD'], await inForce('AAA', 'BBB'));
  const got = await Promise.all([send('let-in', { name }), send('let-in', { name })]);
  expect(got.map(r => r.status).sort()).toEqual([200, 409]);
  expect([(await done()).length, await names()]).toEqual([1, ['AAA', 'DDD']]);
});

test('the Worker says which list may come in: an older, an unknown, a changed, an overtaken or an old one changes nothing', async () => {
  const was = await inForce('AAA', 'BBB'), older = await kept(['AAA', 'XXX'], was), newest = await kept(['AAA', 'DDD'], was), unknown = `${TODAY}-0000000000000000`;
  const nothing = async (): Promise<void> => { expect([await names(), await done(), await DB.prepare('SELECT COUNT(*) AS n FROM notifications').first('n')]).toEqual([['AAA', 'BBB'], [], 0]); };
  for (const name of [older, unknown]) expect(await code(await send('let-in', { name }))).toEqual([409, 'list_moved']);
  for (const body of [{}, { name: '../journal/x' }, { name: newest, members: ['EVIL'] }]) expect(await code(await send('let-in', body))).toEqual([400, 'bad_request']);
  await nothing();
  const key = `lists/${newest}.json`, text = await (await RAW.get(key))!.text();
  await RAW.put(key, text.replace('DDD', 'EVIL'));
  expect([await look(), await code(await send('let-in', { name: newest }))]).toEqual([null, [409, 'no_list']]); // the older one does not step in for it
  await nothing();
  const gone = await kept(['AAA', 'DDD'], 'another version');
  expect([await look(), await code(await send('let-in', { name: gone }))]).toEqual([null, [409, 'no_list']]);
  const old = await kept(['AAA', 'DDD'], was, ago(4));
  expect(await look()).toMatchObject({ name: old, can_use: false });
  expect(await code(await send('let-in', { name: old }))).toEqual([409, 'too_old']);
  await nothing();
});

test('when another list comes in just before the write, nothing changes, nothing is written down and nothing is told', async () => {
  const was = await inForce('AAA', 'BBB'), name = await kept(['AAA', 'DDD'], was);
  let raced = false;
  const slow = new Proxy(DB, { get: (t, k) => {
    if (k !== 'batch') return (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t);
    return async (all: D1PreparedStatement[]) => { if (!raced) { raced = true; await saveUniverse(DB, TODAY, [member('AAA'), member('ZZZ')], `${TODAY}T11:59:59.000Z`); } return t.batch(all); };
  } });
  expect(await code(await send('let-in', { name }, live({ DB: slow })))).toEqual([409, 'list_moved']);
  expect([raced, await names(), await done(), await DB.prepare('SELECT COUNT(*) AS n FROM notifications').first('n')]).toEqual([true, ['AAA', 'ZZZ'], [], 0]);
});

test('a run that has begun keeps the list it began with', async () => {
  const was = await inForce('AAA', 'BBB'), name = await kept(['AAA', 'DDD'], was);
  expect((await send('let-in', { name })).status).toBe(200);
  expect((await membersOfVersion(DB, was, [])).map(m => m.symbol)).toEqual(['AAA', 'BBB']); // a run's row names its version, and that is what each step reads
  // What is held is known in the new one too, so its stop-loss and a sale go on.
  expect((await membersOfVersion(DB, (await versionOn(DB, TODAY))!, ['BBB'])).map(m => m.symbol)).toEqual(['AAA', 'BBB', 'DDD']);
});

test('"build it again" takes nothing from the request, three times a day, a failed one counted, and never two at once', async () => {
  const name = await kept(['AAA', 'DDD'], await inForce('AAA', 'BBB'));
  const first = await send('build', { londonDate: '2020-01-01', letIn: name });
  expect([first.status, WaitingList.parse(await first.json())]).toMatchObject([200, { building: true, builds_left: 2 }]);
  expect(made).toEqual([{ id: `universe-asked-${TODAY}-1`, params: { londonDate: TODAY }, status: 'running' }]);
  for (const path of ['build', 'let-in']) expect(await code(await send(path, { name }))).toEqual([409, 'building']);
  made[0]!.status = 'errored';
  const two = await Promise.all([send('build'), send('build')]);
  expect([two.map(r => r.status).sort(), made.length]).toEqual([[200, 409], 2]);
  made[1]!.status = 'complete';
  vi.spyOn(console, 'error').mockImplementation(() => {});
  refuses = true; expect((await send('build')).status).toBe(500); refuses = false;
  expect([await code(await send('build')), made.length, (await whole()).builds_left]).toEqual([[409, 'no_builds_left'], 2, 0]);
  expect((await done()).map(a => a.action)).toEqual(['universe_build', 'universe_build', 'universe_build']);
  expect(await names()).toEqual(['AAA', 'BBB']);
});

test('no build from a quarter of an hour before the evening run until it has ended, or should have', async () => {
  await inForce('AAA', 'BBB');
  const at = async (time: string): Promise<unknown> => { vi.setSystemTime(Date.parse(`${TODAY}T${time}Z`)); const got = await code(await send('build')); for (const m of made) m.status = 'complete'; return got; };
  const event = (status: string): Promise<unknown> => DB.prepare('INSERT INTO run_events (id, run_id, status, created_at) VALUES (?1, ?2, ?3, ?4)').bind(crypto.randomUUID(), `daily-${account()}-${TODAY}`, status, new Date().toISOString()).run();
  expect([await at('20:59:59'), await at('21:00:00')]).toEqual([[200, undefined], [409, 'run_time']]); // not begun yet
  await event('running');
  expect(await at('22:14:59')).toEqual([409, 'run_time']);
  expect(await at('22:15:00')).toEqual([200, undefined]); // it hangs, and holds the button no longer
  await event('degraded');
  expect(await at('21:40:00')).toEqual([200, undefined]);
  expect(made).toHaveLength(3);
});

test('a build is refused with a sentence before it could take the calls to SEC that the evening run needs', async () => {
  await inForce('AAA', 'BBB');
  const used = (from: number, to: number): Promise<unknown> => DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) WITH RECURSIVE k(n) AS (SELECT ?1 UNION ALL SELECT n + 1 FROM k WHERE n < ?2) SELECT 'kept' || n, 'sec', 'x', 'x', 200, 0, ?3 FROM k").bind(from, to, `${TODAY}T07:00:00.000Z`).run();
  const room = sec.list_per_day - BUILD_CALLS;
  try {
    await used(1, room);
    expect((await send('build')).status).toBe(200);
    made[0]!.status = 'complete';
    await used(room + 1, room + 1);
    const no = await send('build');
    expect([no.status, (await no.json<{ error: { code: string; message: string } }>()).error]).toMatchObject([409, { code: 'calls_kept', message: expect.stringContaining('kept for the evening run') as string }]);
    expect([made.length, (await done()).length]).toEqual([1, 1]); // not begun, and not counted as one of the three
  } finally { await DB.prepare("DELETE FROM raw_fetches WHERE id LIKE 'kept%'").run(); }
});

test('the three builds of a day fit into the part of SEC\'s day that is theirs, and a first evening at its worst into the rest', () => {
  expect([buildFits(2 * BUILD_CALLS), sec.per_day - sec.list_per_day >= 3_800]).toEqual([true, true]); // 3,771: docs/60-capacity-and-budgets.md section 2
});

test('while a list is built the screen hears how far it is: each company once, answered well, since the Owner asked', async () => {
  const called = (name: string, minute: number, status = 200, endpoint = 'sec.submissions'): Promise<unknown> => DB.prepare("INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, r2_key, fetched_at) VALUES (?, 'sec', ?, ?, ?, 0, NULL, ?)")
    .bind(`heard-${crypto.randomUUID()}`, endpoint, `${name}-${k}`, status, `${TODAY}T12:${String(minute).padStart(2, '0')}:00.000Z`).run();
  const of = BUILD_CALLS - 1;
  try {
    vi.setSystemTime(Date.parse(`${TODAY}T12:10:00Z`));
    await called('before', 9);
    expect((await whole()).progress).toBeNull();
    expect(WaitingList.parse(await (await send('build')).json()).progress).toEqual({ read: 0, of });
    await called('list', 11, 200, 'sec.tickers');
    await called('AAA', 11, 503); await called('AAA', 12); await called('AAA', 13); await called('BBB', 13); await called('CCC', 13, 404);
    expect((await whole()).progress).toEqual({ read: 2, of });
    made[0]!.status = 'complete';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await whole()).progress).toBeNull();
  } finally { await DB.prepare("DELETE FROM raw_fetches WHERE id LIKE 'heard%'").run(); }
});

test("the month's own build counts as running too", async () => {
  await kept(['AAA', 'DDD'], await inForce('AAA', 'BBB'));
  made = [{ id: `universe-${TODAY}`, params: {}, status: 'queued' }];
  expect((await whole()).building).toBe(true);
  expect(await code(await send('build'))).toEqual([409, 'building']);
});

test('on sample or recorded data nothing waits, nothing is built and nothing is written', async () => {
  const name = await kept(['AAA', 'DDD'], await inForce('AAA', 'BBB'));
  for (const source of ['demo', 'recorded'] as const) {
    const env = live({ DATA_SOURCE: source });
    expect(await whole(env)).toMatchObject({ waiting: null, in_force: null, building: false, builds_left: 0, failed: null });
    expect([await look(env), await code(await send('let-in', { name }, env)), await code(await send('build', {}, env))]).toEqual([null, [409, 'no_list'], [409, 'no_list']]);
  }
  expect([made, await done(), await names()]).toEqual([[], [], ['AAA', 'BBB']]);
});

test('the list in force: none, the first with all its names in, and the next against the one before it', async () => {
  const at = async (): Promise<unknown> => { const { in_force: i } = await whole(); return i && [i.version, i.comes_in, i.goes_out]; };
  expect(await at()).toBeNull();
  const first = await inForce('AAA', 'BBB', 'CCC');
  expect(await at()).toEqual([first, 3, 0]);
  await send('let-in', { name: await kept(['AAA', 'DDD'], first) });
  expect(await at()).toEqual([await versionOn(DB, TODAY), 1, 2]);
  await saveUniverse(DB, '2026-12-30', [member('AAA'), member('DDD'), member('EEE')], '2026-12-30T09:00:00.000Z'); // by itself, as the monthly one
  expect((await at() as unknown[]).slice(1)).toEqual([1, 0]);
});

test('with no list at all the first can be asked for, and what came of the last build is said until a list has come', async () => {
  const DAY = '2027-02-01'; // its own, because the rows of job_runs stay
  const state = async (): Promise<unknown> => { const { waiting, building, builds_left, failed } = await whole(); return [waiting === null, building, builds_left, failed]; };
  const ends = async (n: number, status: string, ok: boolean, note: string | null, at: string): Promise<void> => {
    made[n - 1]!.status = status;
    if (note !== null) await recordJob(DB, { id: `universe-asked-${DAY}-${n}`, runId: `universe-asked-${DAY}-${n}`, step: 'universe', startedAt: at, finishedAt: at, ok, items: 0, dropped: 0, costMicroUsd: 0, note });
  };
  vi.setSystemTime(Date.parse(`${DAY}T12:00:00Z`));
  expect(await state()).toEqual([true, false, 3, null]);
  expect((await send('build')).status).toBe(200);
  expect(await state()).toEqual([true, true, 2, null]);
  await ends(1, 'complete', false, 'refused: too few US companies; the one in force stays; 3 of 34 coins had a usual day', `${DAY}T12:05:00.000Z`);
  expect(await state()).toEqual([true, false, 2, 'The last build gave no list: too few US companies.']);
  vi.setSystemTime(Date.parse(`${DAY}T12:10:00Z`));
  await send('build');
  expect(await state()).toEqual([true, true, 1, null]); // a new one runs
  await ends(2, 'errored', false, null, '');
  expect(await state()).toEqual([true, false, 1, 'The last build did not finish.']); // it left no row at all
  await recordJob(DB, { id: 'universe-by-hand', runId: 'universe-by-hand', step: 'universe', startedAt: 'x', finishedAt: `${DAY}T12:20:00.000Z`, ok: false, items: 0, dropped: 0, costMicroUsd: 0, note: `6 names, not in force: the first list waits until it has been read; it waits as ${DAY}-0a1b2c3d4e5f6071` });
  expect(await state()).toEqual([true, false, 1, null]); // a list has come since
});

test('a build that could not be finished says so, and a list that was let in after it ends that', async () => {
  const name = await kept(['AAA', 'DDD'], await inForce('AAA', 'BBB'), '2027-03-01');
  const DAY = '2027-03-01'; // its own, because the rows of job_runs stay
  vi.setSystemTime(Date.parse(`${DAY}T12:00:00Z`));
  await send('build');
  made[0]!.status = 'complete';
  await recordJob(DB, { id: made[0]!.id, runId: made[0]!.id, step: 'universe', startedAt: 'x', finishedAt: `${DAY}T12:00:00.000Z`, ok: false, items: 0, dropped: 0, costMicroUsd: 0, note: 'could not be built (Error); the one in force stays' });
  expect((await whole()).failed).toBe('The last build did not finish.');
  expect((await send('let-in', { name })).status).toBe(200);
  expect((await whole()).failed).toBeNull();
});
