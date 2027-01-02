// APP-289, ADR-033: the Owner changes a limit. Kept with what it was, a raise only with the passkey, and nothing that trades reads it yet.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import trading from '../../../config/trading.json';
import { ENDS, LIMIT_NAMES } from '@pentad/core/limits';
import { Audit, ErrorBody, Limits, OrderChallenge, type LimitsSent } from '@pentad/shared/schemas';
import { IN_FORCE, raiseCounts, standings } from '../src/storage/limits.ts';
import { rowHash } from '../src/storage/manifest.ts';
import { CLIENT, HEALTH, ask, makeEnv, serveKeys, token } from './helpers.ts';
import { ownPhone, type Phone } from './passkeys.ts';

const env = makeEnv({ DATA_SOURCE: 'live' }), db = env.DB, ORIGIN = 'https://pentad-preview.example.workers.dev', NOW = '2027-01-05T12:00:00.000Z';
let me = '', n = 0, own: Phone;
const add = (table: string, row: Record<string, string | number | null>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const at = (time: string): void => { vi.setSystemTime(new Date(time)); };
beforeEach(async () => {
  serveKeys(); vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  await db.prepare('DELETE FROM accounts').run();
  me = `lim${++n}`; await add('accounts', { id: me, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  own = await ownPhone(db, env.RAW, me, ORIGIN);
});
afterEach(() => { vi.useRealTimers(); });

type Change = LimitsSent['changes'][number];
const c = (name: Change['name'], from: number, to: number): Change => ({ name, from, to });
let sent = 0;
const send = async (path: string, body?: object): Promise<[number, unknown]> => {
  await db.prepare('DELETE FROM idempotency_keys').run(); // the limit of ten a minute has its own tests
  const r = await ask(`/api/limits${path}`, { env, method: body ? 'POST' : 'GET', ...(body && { body: JSON.stringify(body), headers: mine() }) });
  return [r.status, await r.json()];
};
const mine = (): Record<string, string> => ({ origin: ORIGIN, 'Idempotency-Key': `limit-${sent++}-xxxxxxxxxxxxxxxx` });
const code = ([status, body]: [number, unknown]): [number, string] => [status, ErrorBody.parse(body).error.code];
const stands = async (): Promise<Limits> => Limits.parse((await send(''))[1]);
const kept = async (): Promise<number[]> => (await stands()).limits.map(l => l.kept);
const lower = (...changes: Change[]): Promise<[number, unknown]> => send('', { changes });
const sign = async (...changes: Change[]): ReturnType<Phone['sign']> => own.sign(OrderChallenge.parse((await send('/challenge', { changes }))[1]).challenge);
const raise = async (...changes: Change[]): Promise<[number, unknown]> => send('', { changes, proof: await sign(...changes) });
const rows = async (): Promise<Record<string, unknown>[]> => (await db.prepare('SELECT name, kind, from_value AS "from", to_value AS "to", cause FROM limit_changes WHERE account_id = ? ORDER BY rowid').bind(me).all()).results;
const count = async (table: string): Promise<number> => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>('n'))!;

test('before any change each stands at the value of config/trading.json, and migration 0025 begins there too', async () => {
  expect(await stands()).toMatchObject({ sample: false, no_raise: null, limits: LIMIT_NAMES.map(name => ({ name, in_force: IN_FORCE[name], kept: IN_FORCE[name], waits: null })) });
  // The database can't read the file. Should it change by a commit, a migration has to move the beginning with it, or no change goes in any more.
  const sql = (await db.prepare("SELECT sql FROM sqlite_master WHERE name = 'limit_changes_chain'").first<string>('sql'))!;
  for (const name of LIMIT_NAMES) expect(Number(new RegExp(`WHEN '${name}' THEN (\\d+)`).exec(sql)![1]), name).toBe(IN_FORCE[name]);
});

test('lowering takes a tap and no passkey; it is kept beside what is in force, told, and in the audit trail', async () => {
  expect(await lower(c('max_position', 1000, 800), c('ai_budget', 6_000_000, 4_000_000))).toMatchObject([200, { limits: [{ in_force: 1000, kept: 800, waits: null }, { kept: 200 }, { in_force: 6_000_000, kept: 4_000_000 }] }]);
  expect(await rows()).toEqual([{ name: 'max_position', kind: 'lower', from: 1000, to: 800, cause: null }, { name: 'ai_budget', kind: 'lower', from: 6_000_000, to: 4_000_000, cause: null }]);
  expect((await db.prepare('SELECT title, body, kind, link FROM notifications WHERE account_id = ?').bind(me).all()).results).toEqual([{ title: 'Your limits were changed', body: 'Maximum position 10% to 8%. AI budget $6 to $4. Not in force yet: it counts after the ten practice evenings.', kind: 'safety', link: '/settings/limits' }]);
  expect(Audit.parse(await (await ask('/api/audit?filter=settings', { env })).json()).items.map(i => i.kind)).toEqual(['limits_changed']);
  expect(code(await send('/challenge', { changes: [c('daily_loss', 200, 100)] }))).toEqual([400, 'bad_change']); // nobody is asked for a passkey to lower one
});

test('a raise needs the passkey for exactly these values, and waits for the first evening at least 12 hours away', async () => {
  const up = c('max_position', 1000, 1200);
  expect(code(await send('', { changes: [up] }))).toEqual([409, 'proof_needed']);
  const proof = await sign(up);
  for (const other of [c('max_position', 1000, 1300), c('daily_loss', 200, 250)]) expect(code(await send('', { changes: [other], proof }))).toEqual([401, 'proof_wrong']);
  expect(code(await send('', { changes: [up, c('daily_loss', 200, 250)], proof }))).toEqual([401, 'proof_wrong']); // one more than was signed for
  expect(await rows()).toEqual([]);
  expect(await send('', { changes: [up, c('ai_budget', 6_000_000, 5_000_000)], proof })).toMatchObject([200, { limits: [{ in_force: 1000, kept: 1000, waits: { value: 1200, counts_from: '2027-01-06T21:15:00.000Z', made_at: NOW } }, {}, { kept: 5_000_000 }] }]); // a lowering beside it needs none
  // The answer was lost and the tap goes again: done once. For anything else the proof is spent.
  expect((await send('', { changes: [up, c('ai_budget', 6_000_000, 5_000_000)], proof }))[0]).toBe(200);
  expect(await rows()).toHaveLength(2);
  expect(code(await send('', { changes: [c('max_position', 1000, 1300)], proof }))).toEqual([401, 'proof_wrong']);
});

test('the notice of an AI budget above $6 says that it also waits for the monthly stop', async () => {
  const up = c('ai_budget', 6_000_000, 8_000_000);
  expect((await send('', { changes: [up], proof: await sign(up) }))[0]).toBe(200);
  expect(await db.prepare('SELECT body FROM notifications WHERE account_id = ?').bind(me).first('body')).toBe('AI budget $6 to $8. Not in force yet: it counts after the ten practice evenings. An AI budget above $6 also waits for the stop at $200 a month.');
});

test('the 12 hours are counted to the start of an evening, in London\u2019s own time', () => {
  expect(['2027-01-05T09:15:00.000Z', '2027-01-05T09:15:00.001Z', '2027-01-05T21:10:00.000Z', '2027-07-05T08:15:00.000Z', '2027-07-05T08:16:00.000Z', '2027-03-27T20:00:00.000Z'].map(raiseCounts)).toEqual([
    '2027-01-05T21:15:00.000Z', '2027-01-06T21:15:00.000Z', '2027-01-06T21:15:00.000Z', '2027-07-05T20:15:00.000Z', '2027-07-06T20:15:00.000Z', '2027-03-28T20:15:00.000Z']);
});

test('a raise that waits ends when another, a lower one or the old value is chosen, and each end is written down', async () => {
  await raise(c('max_position', 1000, 1200)); await raise(c('max_position', 1000, 1500));
  expect((await stands()).limits[0]).toMatchObject({ kept: 1000, waits: { value: 1500 } });
  await lower(c('max_position', 1000, 1000));
  expect((await stands()).limits[0]).toMatchObject({ kept: 1000, waits: null });
  await raise(c('max_position', 1000, 1200)); await lower(c('max_position', 1000, 900));
  expect((await rows()).map(r => [r.kind, r.from, r.to, r.cause])).toEqual([
    ['raise', 1000, 1200, null], ['fell_away', 1200, 1000, 'replaced'], ['raise', 1000, 1500, null], ['fell_away', 1500, 1000, 'taken_back'], ['raise', 1000, 1200, null], ['fell_away', 1200, 1000, 'lowered'], ['lower', 1000, 900, null]]);
  // Back up from the lower one is a raise again, also where it doesn't go beyond what is in force.
  expect(code(await send('', { changes: [c('max_position', 900, 1000)] }))).toEqual([409, 'proof_needed']);
  expect((await raise(c('max_position', 900, 1000)))[0]).toBe(200);
  at('2027-01-07T10:00:00.000Z');
  expect((await stands()).limits[0]).toMatchObject({ kept: 1000, waits: null }); // it has waited
  expect((await lower(c('max_position', 1000, 800)))[0]).toBe(200);
  expect((await rows()).slice(-2).map(r => r.kind)).toEqual(['raise', 'lower']); // and didn't fall away
});

test('no raise while trading is stopped or after the daily loss limit, and one that waited is gone; lowering always works', async () => {
  const up = c('daily_loss', 200, 300);
  await raise(up);
  at('2027-01-05T13:00:00.000Z'); await add('switch_events', { id: `on${me}`, account_id: me, state: 'on', cause: 'owner', created_at: '2027-01-05T13:00:00.000Z' });
  expect(await stands()).toMatchObject({ no_raise: 'stopped', limits: [{}, { kept: 200, waits: null }, {}] });
  for (const path of ['/challenge', '']) expect(code(await send(path, { changes: [up] }))).toEqual([409, 'no_raise']);
  expect((await lower(c('daily_loss', 200, 100), c('max_position', 1000, 900)))[0]).toBe(200);
  expect((await rows()).map(r => [r.name, r.kind, r.cause])).toEqual([['daily_loss', 'raise', null], ['daily_loss', 'fell_away', 'stopped'], ['daily_loss', 'lower', null], ['max_position', 'lower', null]]);

  me = `loss${n}`; await db.prepare('DELETE FROM accounts').run(); await add('accounts', { id: me, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' }); own = await ownPhone(db, env.RAW, me, ORIGIN);
  await raise(up);
  await add('loss_days', { id: `l${me}`, account_id: me, london_date: '2027-01-05', baseline_cents: 100, net_flows_cents: 0, value_cents: 90, breached_at: '2027-01-05T14:00:00.000Z' });
  at('2027-01-05T15:00:00.000Z');
  expect(await stands()).toMatchObject({ no_raise: 'loss_limit', limits: [{}, { kept: 200, waits: null }, {}] });
  expect(code(await send('/challenge', { changes: [up] }))).toEqual([409, 'no_raise']);
  expect((await lower(c('daily_loss', 200, 150)))[0]).toBe(200);
  expect((await rows())[1]).toMatchObject({ kind: 'fell_away', cause: 'loss_limit' });
});

test('a stop between the question and the answer refuses the raise, and another change meanwhile is told', async () => {
  const up = c('max_position', 1000, 1200), proof = await sign(up);
  await lower(c('max_position', 1000, 900));
  expect(code(await send('', { changes: [up], proof }))).toEqual([409, 'limits_moved']);
  expect(code(await lower(c('max_position', 1000, 800)))).toEqual([409, 'limits_moved']);
  expect(code(await lower(c('max_position', 900, 900)))).toEqual([409, 'limits_moved']); // nothing to change
});

test('beyond the ends, between the steps, twice the same or nothing at all is refused before anything else', async () => {
  for (const changes of [[], [c('max_position', 1000, 2100)], [c('max_position', 1000, 100)], [c('daily_loss', 200, 175)], [c('ai_budget', 6_000_000, 16_000_000)], [c('ai_budget', 6_000_000, 5_500_000)], [c('max_position', 1000, 900), c('max_position', 1000, 800)], [{ name: 'stop_loss', from: 800, to: 900 }]]) {
    for (const path of ['', '/challenge']) expect(code(await send(path, { changes })), JSON.stringify(changes)).toEqual([400, 'bad_change']);
  }
  expect(await rows()).toEqual([]);
});

/** A row as the code would write it. */
const row = (over: Record<string, string | number | null>): Record<string, string | number | null> => ({ id: `x${Math.random()}`, account_id: me, mode: 'paper', name: 'max_position', kind: 'lower', from_value: 1000, to_value: 800, counts_from: NOW, use_id: null, raise_id: null, cause: null, created_at: NOW, ...over });
test('the database refuses by itself: a raise without its proof, a made-up beginning, a step or an end beyond the list, and a change of what is written', async () => {
  const put = (over: Record<string, string | number | null>): Promise<unknown> => add('limit_changes', row(over)), LATER = '2027-01-06T21:15:00.000Z';
  const up = { kind: 'raise', to_value: 1200, counts_from: LATER };
  await expect(put(up)).rejects.toThrow(/CHECK|no passkey proof/);
  await expect(put({ ...up, use_id: 'none' })).rejects.toThrow('no passkey proof');
  // "Lower" from a value that never was would be a raise in disguise.
  await expect(put({ from_value: 2000, to_value: 1900 })).rejects.toThrow('does not begin at the value before');
  for (const over of [{ to_value: 100 }, { to_value: 850 }, { to_value: 1200 }, { to_value: 800.5 }, { to_value: 'eight' }, { mode: null }, { mode: 'other' }, { name: 'stop_loss' }, { kind: 'other' }, { counts_from: 'soon' }, { created_at: 't' }, { use_id: 'u' }, { cause: 'stopped' }]) await expect(put(over), JSON.stringify(over)).rejects.toThrow(/constraint failed|limit refused/i);

  // A real proof, for another value, another limit, another account or another moment.
  const use = async (terms: string, id: string, { mode = 'paper', asked = NOW, used = NOW, purpose = 'accept' } = {}): Promise<void> => {
    const account = me;
    await add('passkey_questions', { id: `q${id}`, account_id: account, purpose, terms_hash: purpose === 'accept' ? terms : null, mode, host: new URL(ORIGIN).hostname, generation: 1, expires_at: '2027-01-05T12:05:00.000Z', created_at: asked });
    await add('passkey_uses', { id, challenge_id: `q${id}`, passkey_id: (await db.prepare('SELECT id FROM passkeys WHERE account_id = ?').bind(account).first<string>('id'))!, sign_count: 0, created_at: used });
  };
  for (const [k, terms] of ['a3f5'.repeat(16), 'limits|max_position:1000:1300|', 'limits|daily_loss:1000:1200|', 'limits|xmax_position:1000:1200|', 'max_position:1000:1200|', 'x|max_position:1000:1200|', 'limits|max_position:1000:12000|'].entries()) { await use(terms, `u${k}${me}`); await expect(put({ ...up, use_id: `u${k}${me}` }), terms).rejects.toThrow('no passkey proof'); }
  await use('limits|max_position:1000:1200|', `live${me}`, { mode: 'live' });
  await expect(put({ ...up, use_id: `live${me}` })).rejects.toThrow('no passkey proof'); // a yes in live is none in paper
  const PAST = '2027-01-04T12:00:00.000Z';
  await use('limits|max_position:1000:1200|', `past${me}`, { used: PAST });
  await expect(put({ ...up, use_id: `past${me}`, created_at: PAST, counts_from: '2027-01-05T00:00:00.000Z' })).rejects.toThrow('no passkey proof'); // dated back past its 12 hours: older than its own question
  await use('limits|max_position:1000:1200|', `good${me}`);
  await expect(put({ ...up, use_id: `good${me}`, created_at: '2027-01-05T12:00:01.000Z' })).rejects.toThrow('no passkey proof');
  await expect(put({ ...up, use_id: `good${me}`, counts_from: '2027-01-05T21:15:00.000Z' })).rejects.toThrow(/constraint failed/i); // sooner than 12 hours
  const id = `raise${me}`;
  await put({ ...up, id, use_id: `good${me}` });
  await expect(put({ from_value: 1200, to_value: 1100 })).rejects.toThrow('a raise still waits');
  await expect(put({ kind: 'fell_away', from_value: 1200, to_value: 900, raise_id: id, cause: 'stopped' })).rejects.toThrow('not a raise that waits');
  await expect(put({ kind: 'fell_away', from_value: 1200, to_value: 1000, raise_id: id, cause: 'taken_back', created_at: '2027-01-08T12:00:00.000Z', counts_from: '2027-01-08T12:00:00.000Z' })).rejects.toThrow('not a raise that waits'); // it has counted since
  await expect(put({ kind: 'fell_away', from_value: 1200, to_value: 1000, raise_id: id, cause: 'taken_back', created_at: '2027-01-05T11:00:00.000Z', counts_from: '2027-01-05T11:00:00.000Z' })).rejects.toThrow('older than the change before');
  const fall = { kind: 'fell_away', from_value: 1200, to_value: 1000, raise_id: id, cause: 'stopped' };
  await put(fall);
  await expect(put(fall)).rejects.toThrow('journal is immutable');
  await expect(put({ ...up, use_id: `good${me}` })).rejects.toThrow('journal is immutable'); // one proof, one raise
  for (const sql of ['UPDATE limit_changes SET to_value = 900', 'DELETE FROM limit_changes']) await expect(db.prepare(sql).run()).rejects.toThrow('journal is immutable: limit_changes');
  for (const made of [NOW, '2027-01-07T12:00:00.000Z']) await expect(put({ kind: 'lower', from_value: 1200, to_value: 1100, created_at: made, counts_from: made })).rejects.toThrow('does not begin at the value before'); // and never counts later
  await add('switch_events', { id: `s${me}`, account_id: me, state: 'on', cause: 'owner', created_at: NOW });
  await use('limits|max_position:1000:1100|', `late${me}`);
  await expect(put({ ...up, to_value: 1100, use_id: `late${me}` })).rejects.toThrow('trading is stopped');
});

test('a raise that the loss limit met and nobody wrote down: the database takes its end long afterwards, and nothing else before it', async () => {
  await raise(c('max_position', 1000, 1200));
  await add('loss_days', { id: `m${me}`, account_id: me, london_date: '2027-01-05', baseline_cents: 100, net_flows_cents: 0, value_cents: 90, breached_at: '2027-01-05T13:00:00.000Z' });
  at('2027-01-08T12:00:00.000Z');
  const now = '2027-01-08T12:00:00.000Z';
  expect((await stands()).limits[0]).toMatchObject({ kept: 1000, waits: null });
  await expect(add('limit_changes', row({ from_value: 1200, to_value: 1100, created_at: now, counts_from: now }))).rejects.toThrow('a raise still waits');
  expect((await lower(c('max_position', 1000, 900)))[0]).toBe(200);
  expect((await rows()).map(r => [r.kind, r.from, r.to, r.cause])).toEqual([['raise', 1000, 1200, null], ['fell_away', 1200, 1000, 'loss_limit'], ['lower', 1000, 900, null]]);
});

test('what was changed on paper never counts for live: that begins at the file\u2019s values, with a chain of its own', async () => {
  await lower(c('max_position', 1000, 700));
  const limitsOf = async (mode: 'paper' | 'live'): Promise<(number | undefined)[]> => Object.values(await standings(db, me, mode, new Date().toISOString())).map(s => s?.value);
  expect([await limitsOf('paper'), await limitsOf('live')]).toEqual([[700, 200, 6_000_000], [1000, 200, 6_000_000]]);
  await add('limit_changes', row({ mode: 'live', to_value: 900 }));
  await expect(add('limit_changes', row({ mode: 'live', from_value: 700, to_value: 600 }))).rejects.toThrow('does not begin at the value before');
  expect([await limitsOf('paper'), await limitsOf('live')]).toEqual([[700, 200, 6_000_000], [900, 200, 6_000_000]]);
});

test('a raise needs a sign-in of the last day; lowering doesn\u2019t', async () => {
  at('2027-01-04T12:59:00.000Z'); // the helper's token is two hours old when it is made
  const jwt = await token({ exp: 3 * 86_400 }); at(NOW);
  const go = async (path: string, change: Change): Promise<[number, unknown]> => { const r = await ask(`/api/limits${path}`, { env, method: 'POST', jwt, headers: mine(), body: JSON.stringify({ changes: [change] }) }); return [r.status, await r.json()]; };
  for (const path of ['', '/challenge']) expect(code(await go(path, c('max_position', 1000, 1200)))).toEqual([401, 'sign_in_again']);
  expect((await go('', c('max_position', 1000, 900)))[0]).toBe(200);
});

test('nobody but the Owner changes one: not without a sign-in, not with the health check\u2019s pass, and the sample keeps nothing', async () => {
  const before = await count('limit_changes'), body = JSON.stringify({ changes: [c('max_position', 1000, 800)] });
  const pass = await token({ aud: HEALTH, claims: { type: 'app', common_name: CLIENT, sub: '' } });
  expect((await ask('/api/health', { env, jwt: pass })).status).toBe(200); // the pass is a good one
  for (const jwt of [null, pass, await token({ claims: { type: 'app', email: 'other@example.invalid' } })]) for (const path of ['/api/limits', '/api/limits/challenge']) {
    expect((await ask(path, { env, method: 'POST', body, headers: mine(), jwt })).status, path).toBe(401);
  }
  expect((await ask('/api/limits', { env, jwt: pass })).status).toBe(401); // nor does it read them
  const sample = await ask('/api/limits', { env: makeEnv({ DATA_SOURCE: 'demo' }), method: 'POST', body, headers: mine() });
  expect(sample.status).toBe(404);
  expect(await count('limit_changes')).toBe(before);
});

test('nothing that proposes, checks, buys or pays for the AI reads them yet: only the page\u2019s own files name the table, and the file\u2019s limits stay', async () => {
  const code = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  expect(Object.entries(code).filter(([, text]) => /limit_changes|storage\/limits\.ts|limitsAt/.test(text)).map(([file]) => file.replace('../src/', '')).sort()).toEqual(['routes/limits.ts', 'routes/now.ts', 'storage/limits.ts']);
  await lower(c('max_position', 1000, 200));
  const agents = await (await ask('/api/agents', { env })).json<{ limits: object }>();
  expect(agents.limits).toEqual({ max_position_bps: trading.risk.MAX_POSITION_PCT * 100, daily_loss_bps: trading.risk.DAILY_LOSS_LIMIT_PCT * 100, daily_budget_cents: trading.budgets.AI_DAILY_BUDGET_USD * 100 });
  expect(await kept()).toEqual([200, 200, 6_000_000]);
  expect(LIMIT_NAMES.every(name => IN_FORCE[name] >= ENDS[name].from && IN_FORCE[name] <= ENDS[name].to)).toBe(true);
});

test('an evening\u2019s row keeps its seal: the new column holds nothing and counts for nothing', async () => {
  const old = { id: `daily-${me}`, account_id: me, london_date: '2027-01-02', universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: 't' };
  await add('runs', old);
  const stored = (await db.prepare('SELECT * FROM runs WHERE id = ?').bind(old.id).first<Record<string, string | number | null>>())!, { limits_json, ...before } = stored;
  expect(limits_json).toBeNull();
  expect(await rowHash('runs', stored)).toBe(await rowHash('runs', before));
});
