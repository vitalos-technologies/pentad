// ADR-018, SEC-014, SEC-015: no order and no Resume without the Owner's passkey, made for that one thing and used once.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { formatDecimal } from '@pentad/core/decimal';
import { termsHash } from '@pentad/core/passkey';
import { ErrorBody, NewCode, OrderChallenge, PasskeyChallenge, Passkeys, Switched } from '@pentad/shared/schemas';
import { ConfirmResult } from '@pentad/shared/schemas/changes';
import { switchState, turnOn } from '../../src/broker/switch.ts';
import { tick } from '../../src/broker/watch.ts';
import type { App } from '../../src/env.ts';
import { idempotent } from '../../src/idempotency.ts';
import { passkeys } from '../../src/routes/passkeys.ts';
import { proposalChanges } from '../../src/routes/proposal-changes.ts';
import { safety } from '../../src/routes/safety.ts';
import { ask, makeEnv, serveKeys } from '../helpers.ts';
import { STATE, bent, ownPhone, phone, setState, type Phone } from '../passkeys.ts';
import { all, bench, db, pid, type Bench } from './bench.ts';

const ORIGIN = 'https://pentad-preview.example.workers.dev', OTHER = 'https://pentad.example.workers.dev';
const BODY = { qty: '9.895', limit_price: '414', stop_price: '379.6', max_cost_cents: 409_653 };
const raw = makeEnv().RAW;
beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await db.prepare('DELETE FROM idempotency_keys').run(); });

/** What the tests read of an answer without its schema. */
interface Said { outcome?: string; order_id?: string | null; switch?: { on: boolean } }
type Send = (path: string, body?: unknown, how?: { key?: string; origin?: string; method?: string; live?: boolean; counted?: boolean }) => Promise<[number, Said]>;
/** The routes as the Worker has them, behind the idempotency layer, on this bench's desk. */
const api = (b: Bench): Send => {
  const app = new Hono<App>().use('*', async (c, next) => { c.set('tokenIssuedAt', new Date()); await next(); }).use('*', idempotent)
    .route('/api/proposals', proposalChanges(() => b.desk)).route('/api', safety(() => b.desk)).route('/api/passkeys', passkeys);
  return async (path, body = {}, { key = pid().padEnd(16, 'x'), origin = ORIGIN, method = 'POST', live = false, counted = false } = {}) => {
    if (!counted) await db.prepare("UPDATE idempotency_keys SET created_at = '2000-01-01T00:00:00.000Z'").run(); // ten a minute has its own test
    const res = await ask(`/api${path}`, { app, origin, method, headers: { 'idempotency-key': key, origin }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}), env: makeEnv({ DATA_SOURCE: 'live', ...(live ? { TRADING_MODE: 'live' } : {}) }) });
    return [res.status, await res.json()];
  };
};
const code = ([status, body]: [number, unknown]): [number, string] => [status, ErrorBody.parse(body).error.code];
const count = async (table: string, id: string): Promise<number> => (await all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE proposal_id = ?`, id))[0]!.n;
interface Ready { b: Bench; send: Send; own: Phone; id: string; question: () => Promise<string>; confirm: (proof: unknown, body?: object, how?: Parameters<Send>[2]) => Promise<[number, Said]>; nothing: (what: string) => Promise<void> }
/** An approved proposal and the Owner's phone. */
const ready = async (counter = 0): Promise<Ready> => {
  const b = await bench(), id = pid(), send = api(b), own = await ownPhone(db, raw, b.account, ORIGIN, counter);
  await db.prepare('DELETE FROM accounts').run();
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  await b.propose(id);
  expect((await send(`/proposals/${id}/approve`))[0]).toBe(200);
  const place = vi.spyOn(b.broker, 'placeOrder');
  return {
    b, send, own, id, question: async () => OrderChallenge.parse((await send(`/proposals/${id}/challenge`, BODY))[1]).challenge,
    confirm: (proof, body = BODY, how) => send(`/proposals/${id}/confirm`, { ...body, proof }, how),
    nothing: async what => { expect([place.mock.calls.length, await count('orders', id)], what).toEqual([0, 0]); },
  };
};

test('confirm with a proof sends one order; the proof is used up with the decision, and the same one again finds that order', async () => {
  const { b, own, id, question, confirm } = await ready();
  const proof = await own.sign(await question()), [status, sent] = await confirm(proof);
  expect([status, ConfirmResult.parse(sent).outcome]).toEqual([200, 'sent']);
  expect(await all('SELECT c.purpose, c.subject_id, c.mode, c.host FROM passkey_uses u JOIN passkey_challenges c ON c.id = u.challenge_id WHERE c.account_id = ?', b.account)).toEqual([{ purpose: 'confirm', subject_id: id, mode: 'paper', host: new URL(ORIGIN).hostname }]);
  // The answer was lost: the repeat finds the order, with the old proof or with none.
  for (const again of [proof, null]) expect((await confirm(again))[1]).toMatchObject({ outcome: 'sent', order_id: sent.order_id });
  expect(await b.broker.openOrders()).toHaveLength(1);
});

test('each check made wrong by itself: nothing is sent, and no order is written', async () => {
  const { b, send, own, id, question, confirm, nothing } = await ready(), stranger = await phone(ORIGIN);
  const good = await own.sign(await question());
  const cases: [string, number, string, () => unknown][] = [
    ['no proof', 409, 'proof_needed', () => null],
    ['a question that is not ours', 401, 'proof_wrong', () => own.sign('A'.repeat(43))],
    ['no question at all', 401, 'proof_wrong', () => ({ ...good, client_data: 'eA' })],
    ['another origin', 401, 'proof_wrong', async () => own.sign(await question(), { origin: 'https://evil.example' })],
    ['another host', 401, 'proof_wrong', async () => own.sign(await question(), { host: 'workers.dev' })],
    ['touched and not verified', 401, 'proof_wrong', async () => own.sign(await question(), { flags: 0x19 })],
    ['the answer to making a passkey', 401, 'proof_wrong', async () => own.sign(await question(), { type: 'webauthn.create' })],
    ['a passkey nobody knows', 401, 'proof_wrong', async () => stranger.sign(await question())],
    ['signed by another key under a known name', 401, 'proof_wrong', async () => ({ ...await stranger.sign(await question()), passkey_id: own.id })],
    ['a changed signature', 401, 'proof_wrong', () => ({ ...good, signature: bent(good.signature) })],
  ];
  for (const [what, status, why, make] of cases) { expect(code(await confirm(await make())), what).toEqual([status, why]); await nothing(what); }
  // Right in itself, and about something else.
  const second = pid();
  await b.propose(second, { symbol: 'WHOL', qty: '1', limit: '10', stop: '9.2', reference: '10' });
  await send(`/proposals/${second}/approve`);
  const its = OrderChallenge.parse((await send(`/proposals/${second}/challenge`, { qty: '1', limit_price: '10', stop_price: '9.2', max_cost_cents: 1_000 }))[1]);
  expect(code(await confirm(await own.sign(its.challenge))), 'another proposal').toEqual([401, 'proof_wrong']);
  const stop = await db.prepare("INSERT INTO passkey_challenges (id, account_id, purpose, subject_id, mode, host, generation, expires_at, created_at) VALUES ('resuming', ?, 'resume', ?, 'paper', ?, 1, '9', '1')").bind(b.account, id, new URL(ORIGIN).hostname).run();
  expect(stop.success).toBe(true);
  expect(code(await confirm(await own.sign('resuming'))), 'for resuming').toEqual([401, 'proof_wrong']);
  expect(code(await confirm(good, BODY, { live: true })), 'paper for live').toEqual([401, 'proof_wrong']);
  expect(code(await confirm(await own.sign(await question(), { origin: OTHER, host: new URL(OTHER).hostname }), BODY, { origin: OTHER })), 'the other address').toEqual([401, 'proof_wrong']);
  expect(code(await confirm(good, { ...BODY, qty: '9.894' })), 'other figures').toEqual([409, 'screen_differs']);
  await nothing('about something else');
  expect((await confirm(good))[1]).toMatchObject({ outcome: 'sent' }); // none of that used it up
});

test('a question lasts five minutes, and none is given for what cannot be sent', async () => {
  const { b, send, own, id, question, confirm, nothing } = await ready();
  const proof = await own.sign(await question()), start = Date.parse(b.clock.now);
  b.clock.now = new Date(start + 5 * 60_000 + 1).toISOString();
  expect(code(await confirm(proof))).toEqual([409, 'proof_needed']);
  // It runs out while the checks are being made.
  b.clock.now = new Date(start + 5 * 60_000 + 2).toISOString();
  const late = await own.sign(await question()), { account } = b.broker;
  vi.spyOn(b.broker, 'account').mockImplementation(async () => { b.clock.now = new Date(start + 10 * 60_000 + 3).toISOString(); return account.call(b.broker); });
  expect(code(await confirm(late))).toEqual([409, 'proof_needed']);
  await nothing('too late');
  const ask = async (figures: object = BODY, of = id): Promise<[number, string]> => code(await send(`/proposals/${of}/challenge`, figures));
  expect(await ask()).toEqual([409, 'approval_lapsed']);
  expect(await ask(BODY, 'nothing')).toEqual([404, 'not_found']);
  await send(`/proposals/${id}/approve`);
  expect(await ask({ ...BODY, limit_price: '415' })).toEqual([409, 'screen_differs']);
  expect(await ask({})).toEqual([400, 'bad_request']);
  const other = pid();
  await b.propose(other);
  expect(await ask(BODY, other)).toEqual([409, 'not_approved']);
});

test('one proof twice at the same moment is one order; one that a failed check used up is spent', async () => {
  const { b, own, question, confirm } = await ready();
  const proof = await own.sign(await question());
  const answers = await Promise.all([confirm(proof), confirm(proof), confirm(proof)]);
  expect(new Set(answers.map(([, a]) => a.order_id)).size).toBe(1);
  expect(await b.broker.openOrders()).toHaveLength(1);

  const c = await ready();
  await turnOn(db, c.b.account, 'owner', 'You stopped trading.', c.b.clock.now);
  await c.b.propose(`${c.id}-2`);
  await c.b.insert('proposal_events', { id: pid(), proposal_id: `${c.id}-2`, status: 'approved', created_at: c.b.clock.now });
  const two = async (proofNow: unknown): Promise<[number, Said]> => c.send(`/proposals/${c.id}-2/confirm`, { ...BODY, proof: proofNow });
  const its = await c.own.sign(OrderChallenge.parse((await c.send(`/proposals/${c.id}-2/challenge`, BODY))[1]).challenge);
  expect((await two(its))[1]).toMatchObject({ outcome: 'blocked', order_id: null });
  expect(await count('orders', `${c.id}-2`)).toBe(0);
  expect(await all('SELECT 1 AS used FROM passkey_uses u JOIN passkey_challenges q ON q.id = u.challenge_id WHERE q.subject_id = ?', `${c.id}-2`)).toEqual([{ used: 1 }]);
  await c.b.insert('proposal_events', { id: pid(), proposal_id: `${c.id}-2`, status: 'approved', created_at: c.b.clock.now });
  expect(code(await two(its))).toEqual([409, 'proof_needed']);
});

test('every figure of the order is part of what is signed for, its maximum cost too', async () => {
  const { b, question } = await ready();
  await question();
  expect(await all('SELECT terms_hash AS signed FROM passkey_challenges WHERE account_id = ?', b.account)).toEqual([{ signed: await termsHash(['buy', 'NOVA', '9.895', '414', '379.6', '409653']) }]);
});

test('the passkey is removed while the checks are being made: the decision starts over and finds it gone', async () => {
  const { b, send, own, question, confirm, nothing } = await ready(), proof = await own.sign(await question()), { account } = b.broker;
  let gone = false;
  vi.spyOn(b.broker, 'account').mockImplementation(async () => { if (!gone) { gone = true; expect((await send(`/passkeys/${own.id}`, undefined, { method: 'DELETE' }))[0]).toBe(200); } return account.call(b.broker); });
  expect(code(await confirm(proof))).toEqual([401, 'proof_wrong']);
  expect(gone).toBe(true);
  await nothing('removed meanwhile');
});

test('a Resume whose proof runs out while it is being checked ends nothing', async () => {
  const { b, send, own } = await ready(), start = Date.now(), get = raw.get.bind(raw);
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  try {
    const ends = Switched.parse((await send('/switch', { state: 'on' }))[1]).switch.event!, proof = await own.sign(OrderChallenge.parse((await send('/switch/challenge', { ends }))[1]).challenge);
    vi.spyOn(raw, 'get').mockImplementation((async (key: string) => { const object = await get(key); vi.setSystemTime(start + 5 * 60_000 + 1); return object; }));
    expect(code(await send('/switch', { state: 'off', ends, proof }))).toEqual([409, 'proof_needed']);
    expect((await switchState(db, b.account)).on).toBe(true);
  } finally { vi.useRealTimers(); }
});

test('the broker never got it: a repeat without a proof sends nothing, and a new proof sends it once', async () => {
  const { b, own, question, confirm } = await ready();
  b.broker.misbehave('placeOrder', 'lost_request');
  const first = await own.sign(await question());
  await confirm(first);
  b.clock.now = new Date(Date.parse(b.clock.now) + 120_000).toISOString();
  await tick(b.desk, b.account);
  expect(await b.broker.openOrders()).toEqual([]);
  for (const old of [null, first]) expect(code(await confirm(old))).toEqual([409, 'proof_needed']);
  expect(await b.broker.openOrders()).toEqual([]);
  expect((await confirm(await own.sign(await question())))[1]).toMatchObject({ outcome: 'sent' });
  expect(await b.broker.openOrders()).toHaveLength(1);
});

test('a passkey that counts has to count up', async () => {
  const { b, own, id, question, confirm, nothing } = await ready(7);
  await b.insert('passkey_challenges', { id: 'counted', account_id: b.account, purpose: 'add', mode: 'paper', host: new URL(ORIGIN).hostname, generation: 1, expires_at: '9', created_at: '1' });
  await b.insert('passkey_uses', { id: pid(), challenge_id: 'counted', passkey_id: own.id, sign_count: 12, created_at: '2' });
  expect(code(await confirm(await own.sign(await question())))).toEqual([401, 'proof_wrong']); // 8: a copy of it, further back
  await nothing(id);
  own.counter = 12;
  expect((await confirm(await own.sign(await question())))[1]).toMatchObject({ outcome: 'sent' });
});

test('what stands beside the database is missing, broken or of another generation: nothing is asked, sent or resumed, and Stop works', async () => {
  const { b, send, own, id, question, confirm, nothing } = await ready();
  const proof = await own.sign(await question()), states: [string, () => Promise<unknown>, number, string, string][] = [
    ['missing', () => raw.delete(STATE), 503, 'passkeys_unavailable', 'unknown'],
    ['not JSON', () => raw.put(STATE, 'x'), 503, 'passkeys_unavailable', 'unknown'],
    ['another word', () => raw.put(STATE, '{"passkey_has_existed":"maybe","generation":1}'), 503, 'passkeys_unavailable', 'unknown'],
    ['no whole number', () => raw.put(STATE, '{"passkey_has_existed":"yes","generation":"1"}'), 503, 'passkeys_unavailable', 'unknown'],
    ['raised after a restore', () => setState(raw, 'yes', 2), 401, 'proof_wrong', 'restored'],
  ];
  for (const [what, put, status, why] of states) {
    await put();
    expect(code(await confirm(proof)), what).toEqual([status, why]);
    expect(code(await send(`/proposals/${id}/challenge`, BODY)), what).toEqual(status === 503 ? [503, why] : [409, 'no_passkey']);
    await nothing(what);
  }
  for (const [what, put, status, why, standing] of states) {
    await put();
    const stopped = Switched.parse((await send('/switch', { state: 'on' }))[1]);
    expect(stopped.switch.on, what).toBe(true);
    expect(code(await send('/switch/challenge', { ends: stopped.switch.event })), what).toEqual(status === 503 ? [503, why] : [409, 'no_passkey']);
    expect(code(await send('/switch', { state: 'off', ends: stopped.switch.event, proof })), what).toEqual([status, why]);
    expect(code(await send('/passkeys/challenge', { with: 'passkey' })), what).toEqual(status === 503 ? [503, why] : [409, 'no_passkey']);
    const seen = Passkeys.parse((await send('/passkeys', undefined, { method: 'GET' }))[1]);
    expect([seen.standing, seen.passkeys, seen.ever], what).toEqual([standing, [], true]);
    await nothing(what);
  }
  expect((await switchState(db, b.account)).on).toBe(true);
});

test('Resume: only with a proof for the stop that is in force', async () => {
  const { b, send, own, question } = await ready();
  const forOrder = await own.sign(await question());
  const first = Switched.parse((await send('/switch', { state: 'on' }))[1]).switch.event!;
  const off = (ends: string, proof: unknown): Promise<[number, Said]> => send('/switch', { state: 'off', ends, proof });
  const touch = async (ends: string): Promise<unknown> => own.sign(OrderChallenge.parse((await send('/switch/challenge', { ends }))[1]).challenge);
  expect(code(await off(first, null))).toEqual([409, 'proof_needed']);
  expect(code(await off(first, forOrder))).toEqual([401, 'proof_wrong']);
  const older = await touch(first);
  const second = Switched.parse((await send('/switch', { state: 'on' }))[1]).switch.event!;
  expect((await off(first, older))[1]).toMatchObject({ done: false, switch: { on: true, event: second } });
  expect(code(await off(second, older))).toEqual([401, 'proof_wrong']);
  expect(code(await send('/switch/challenge', { ends: first }))).toEqual([409, 'not_this_stop']);
  expect((await switchState(db, b.account)).on).toBe(true);
  const good = await touch(second);
  expect((await Promise.all([off(second, good), off(second, good)])).map(([, a]) => a.switch?.on)).toEqual([false, false]);
  expect(await all("SELECT state FROM switch_events WHERE account_id = ? ORDER BY rowid", b.account)).toEqual([{ state: 'on' }, { state: 'on' }, { state: 'off' }]);
  expect(await all("SELECT subject_kind AS kind FROM owner_actions WHERE account_id = ? AND action = 'switch_off'", b.account)).toEqual([{ kind: 'switch' }]); // one, for the one that went well
  expect((await send('/switch', { state: 'on' }))[1]).toMatchObject({ switch: { on: true } });
  const third = (await switchState(db, b.account)).event!;
  expect(code(await off(third, good))).toEqual([401, 'proof_wrong']);
});

/** An account with no passkey yet. */
const fresh = async (): Promise<{ b: Bench; send: Send; own: Phone }> => {
  const b = await bench();
  await db.prepare('DELETE FROM accounts').run();
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-01-01T00:00:00Z' });
  await setState(raw, 'no');
  return { b, send: api(b), own: await phone(ORIGIN) };
};
const begin = async (send: Send): Promise<PasskeyChallenge> => PasskeyChallenge.parse((await send('/passkeys/challenge', { with: 'passkey' }))[1]);

test('the first passkey needs no proof, there is one first, and its code is shown once and kept nowhere', async () => {
  const { b, send, own } = await fresh(), said: string[] = [];
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => { said.push(a.join(' ')); });
  const other = await phone(ORIGIN), [one, two] = [await begin(send), await begin(send)];
  expect([one.prove, one.existing_ids, one.rp_id]).toEqual([null, [], new URL(ORIGIN).hostname]);
  const key = 'first-passkey-key', body = await own.make(one, 'Phone');
  const [[status, made], second] = [await send('/passkeys', body, { key }), await send('/passkeys', await other.make(two, 'Computer'))];
  expect([status, code(second)]).toEqual([200, [409, 'proof_needed']]);
  const got = NewCode.parse(made);
  expect(got).toMatchObject({ standing: 'ok', ever: true, code: false, reset: null, passkeys: [{ id: own.id, name: 'Phone' }], notices: [{ kind: 'added', text: 'A passkey was added: Phone.' }] });
  expect(JSON.parse(await (await raw.get(STATE))!.text())).toEqual({ passkey_has_existed: 'yes', generation: 1 });
  // The same request again: it was made, and its answer is gone.
  expect(code(await send('/passkeys', body, { key }))).toEqual([409, 'in_progress']);

  const plain = got.new_code.replaceAll('-', '');
  expect(plain).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  const { results: tables } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>();
  expect(tables.length).toBeGreaterThan(40);
  for (const { name } of tables) { const text = JSON.stringify(await all(`SELECT * FROM ${name}`)); expect(text.includes(plain) || text.includes(got.new_code), name).toBe(false); }
  expect(said.join('\n')).not.toMatch(new RegExp(`${plain}|${got.new_code}`));

  // It counts once it is typed back, in any way a person types.
  const typed = async (c: string): Promise<[number, Said]> => send('/passkeys/code/confirm', { code: c });
  expect(code(await typed('0'.repeat(26)))).toEqual([422, 'wrong_code']);
  expect(Passkeys.parse((await send('/passkeys', undefined, { method: 'GET' }))[1]).code).toBe(false);
  for (let i = 0; i < 2; i++) expect(Passkeys.parse((await typed(` ${got.new_code.toLowerCase().replaceAll('-', ' ')}`))[1])).toMatchObject({ code: true, notices: [{ kind: 'code' }, { kind: 'added' }].sort(() => 0) });
  expect((await all<{ title: string }>('SELECT title FROM notifications WHERE account_id = ? ORDER BY rowid', b.account)).map(n => n.title)).toEqual(['Passkey added', 'Recovery code set']);
  expect((await all<{ body: string }>("SELECT body FROM notifications WHERE account_id = ? AND title = 'Recovery code set'", b.account))[0]!.body).toBe('Your recovery code is in force. Keep it where you can get at it without this device.'); // there was none before
});

test('two first passkeys at the same moment: one is made', async () => {
  const { b, send, own } = await fresh(), other = await phone(ORIGIN), asks = [await begin(send), await begin(send)];
  const answers = await Promise.all([send('/passkeys', await own.make(asks[0]!, 'Phone')), send('/passkeys', await other.make(asks[1]!, 'Computer'))]);
  expect(answers.map(a => a[0]).sort()).toEqual([200, 409]);
  expect(await all('SELECT COUNT(*) AS n FROM passkeys WHERE account_id = ?', b.account)).toEqual([{ n: 1 }]);
});

test('another passkey takes a proof for adding one; and once there has been one, the next is never a first', async () => {
  const { b, send, own } = await fresh(), computer = await phone(ORIGIN);
  await send('/passkeys', await own.make(await begin(send), 'Phone'));
  const add = async (p: Phone, name: string, prove: (a: PasskeyChallenge) => Promise<Parameters<Phone['make']>[2]>): Promise<[number, Said]> => { const a = await begin(send); return send('/passkeys', await p.make(a, name, await prove(a))); };
  expect(code(await add(computer, 'Computer', async () => null))).toEqual([409, 'proof_needed']);
  expect(code(await add(computer, 'Computer', a => computer.sign(a.prove!.challenge)))).toEqual([401, 'proof_wrong']);
  expect(code(await add(computer, 'Computer', a => own.sign(a.challenge)))).toEqual([401, 'proof_wrong']); // the question for the new one
  let used: Awaited<ReturnType<Phone['sign']>> | null = null;
  expect((await add(computer, 'Computer', async a => (used = await own.sign(a.prove!.challenge))))[0]).toBe(200);
  expect(code(await add(await phone(ORIGIN), 'Third', async () => used))).toEqual([409, 'proof_needed']);
  expect(code(await add(own, 'Phone again', a => own.sign(a.prove!.challenge)))).toEqual([409, 'passkey_exists']);
  expect(await all('SELECT name FROM passkeys WHERE account_id = ? ORDER BY rowid', b.account)).toEqual([{ name: 'Phone' }, { name: 'Computer' }]);

  // Removing needs no proof; what was removed proves nothing, and twice is as good as once.
  const drop = (p: Phone): Promise<[number, Said]> => send(`/passkeys/${p.id}`, undefined, { method: 'DELETE' });
  const open = await begin(send);
  for (let i = 0; i < 2; i++) expect(Passkeys.parse((await drop(own))[1]).passkeys.map(p => p.name)).toEqual(['Computer']);
  expect(code(await send('/passkeys', await (await phone(ORIGIN)).make(open, 'Third', await own.sign(open.prove!.challenge))))).toEqual([401, 'proof_wrong']);
  await drop(computer);
  expect(code(await send('/passkeys/nobody', undefined, { method: 'DELETE' }))).toEqual([404, 'not_found']);
  for (const existed of ['yes', 'no'] as const) { await setState(raw, existed); expect(code(await send('/passkeys/challenge', { with: 'passkey' })), existed).toEqual([409, 'no_passkey']); }
  expect(code(await send('/passkeys', await own.make({ challenge: 'x' }, 'Phone')))).toEqual([401, 'proof_wrong']);
  const left = Passkeys.parse((await send('/passkeys', undefined, { method: 'GET' }))[1]);
  expect([left.passkeys, left.ever, left.notices.map(n => n.kind).sort()]).toEqual([[], true, ['added', 'added', 'removed', 'removed']]);
  // The door with a recovery code is not there yet.
  expect(code(await send('/passkeys/challenge', { with: 'code' }))).toEqual([409, 'no_reset']);
});

test('the same new passkey sent three times at once: whoever gets a code gets the one that counts', async () => {
  const { send, own } = await fresh(), computer = await phone(ORIGIN);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await send('/passkeys', await own.make(await begin(send), 'Phone'));
  const ask = await begin(send), body = await computer.make(ask, 'Computer', await own.sign(ask.prove!.challenge));
  const answers = await Promise.all([send('/passkeys', body), send('/passkeys', body), send('/passkeys', body)]), codes = answers.flatMap(([status, a]) => (status === 200 ? [NewCode.parse(a).new_code] : []));
  expect(codes).toHaveLength(1);
  for (const [status, a] of answers) if (status !== 200) expect(['busy', 'passkey_exists', 'proof_needed']).toContain(ErrorBody.parse(a).error.code);
  expect((await send('/passkeys/code/confirm', { code: codes[0] }))[0]).toBe(200);
});

test('the first passkey cannot be stored after "there has been one" was: it says so, and nothing opens the door again', async () => {
  const { b, send, own } = await fresh(), body = await own.make(await begin(send), 'Phone'), batch = vi.spyOn(db, 'batch');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  batch.mockRejectedValue(new Error('the database is gone'));
  expect(code(await send('/passkeys', body))).toEqual([500, 'half_done']);
  batch.mockRestore();
  expect(await all('SELECT 1 FROM passkeys WHERE account_id = ?', b.account)).toEqual([]);
  expect(code(await send('/passkeys/challenge', { with: 'passkey' }))).toEqual([409, 'no_passkey']);
  expect(Passkeys.parse((await send('/passkeys', undefined, { method: 'GET' }))[1])).toMatchObject({ ever: true, passkeys: [] });
});

test('API-005: questions are counted by themselves, ten a minute', async () => {
  const { send } = await fresh();
  for (let i = 0; i < 10; i++) expect((await send('/passkeys/challenge', { with: 'passkey' }, { counted: true }))[0]).toBe(200);
  expect(code(await send('/passkeys/challenge', { with: 'passkey' }, { counted: true }))).toEqual([429, 'too_many_changes']);
  for (let i = 0; i < 10; i++) expect(code(await send('/passkeys/nobody', undefined, { method: 'DELETE', counted: true }))[0]).toBe(404);
  expect(code(await send('/passkeys/nobody', undefined, { method: 'DELETE', counted: true }))).toEqual([429, 'too_many_changes']);
});

// ---- the drill of the kill switch (RSK-024, OPS-030, gates/phase-8.yaml) ----
test('drill: the kill switch goes on, everything but the stop is cancelled and blocked, it goes off, and service is normal again', async () => {
  const { b, send, own, question, confirm } = await ready();
  const place = vi.spyOn(b.broker, 'placeOrder');
  const open = async (): Promise<string[]> => (await b.broker.openOrders()).map(o => `${o.symbol} ${o.side} ${o.type}`).sort();
  /** The Owner's whole way to an order: the proposal, the review, the question, the touch, and the yes. */
  const order = async (over: Parameters<Bench['propose']>[1]): Promise<[number, Said]> => {
    const id = pid(), s = await b.propose(id, over), body = { qty: formatDecimal(s.qty), limit_price: s.limitPrice === null ? null : formatDecimal(s.limitPrice), stop_price: s.stopPrice === null ? null : formatDecimal(s.stopPrice), max_cost_cents: s.maxCostCents === null ? null : Number(s.maxCostCents) };
    await send(`/proposals/${id}/approve`);
    const asked = await send(`/proposals/${id}/challenge`, body);
    if (asked[0] !== 200) return asked;
    return send(`/proposals/${id}/confirm`, { ...body, proof: await own.sign(OrderChallenge.parse(asked[1]).challenge) });
  };
  const COIN = { symbol: 'COIN/USD', assetClass: 'crypto', qty: '1', limit: '100', stop: '92', reference: '100' } as const;

  // Before: a holding with its stop, a buy that waits at the broker, and a proposal that waits for the Owner.
  expect((await confirm(await own.sign(await question())))[1]).toMatchObject({ outcome: 'sent' });
  b.clock.now = '2026-12-30T14:31:00Z';
  await tick(b.desk, b.account);
  b.desk.prices = { latest: async symbols => new Map(symbols.map(s => [s, { price: s === 'COIN/USD' ? 100n * 1_000_000_000n : 413n * 1_000_000_000n, at: b.clock.now }])) };
  b.broker.fillAtMost('x', 0n);
  expect((await order({ ...COIN, madeAt: b.clock.now }))[1]).toMatchObject({ outcome: 'sent' });
  const waiting = pid();
  await b.propose(waiting, { side: 'sell', madeAt: b.clock.now });
  expect(await open()).toEqual(['COIN/USD buy limit', 'NOVA sell stop']);
  const [stop] = (await b.broker.openOrders()).filter(o => o.type === 'stop'), sent = place.mock.calls.length;

  // On: one tap, no passkey. A minute later only the stop is left, and nothing new gets through, a sale neither.
  const on = (await send('/switch', { state: 'on' }))[1] as Switched;
  expect(on).toMatchObject({ done: true, switch: { on: true, cause: 'owner' } });
  b.clock.now = '2026-12-30T14:32:00Z';
  await tick(b.desk, b.account);
  expect(await open()).toEqual(['NOVA sell stop']);
  expect(await all('SELECT status FROM v_proposal_status WHERE proposal_id = ?', waiting)).toEqual([{ status: 'expired' }]);
  for (const over of [{ ...COIN }, { side: 'sell' as const }]) expect((await order({ ...over, madeAt: b.clock.now }))[0]).not.toBe(200);
  expect([place.mock.calls.length, await open()]).toEqual([sent, ['NOVA sell stop']]);

  // Off: only with the passkey, for this very stop.
  const ends = on.switch.event;
  expect(code(await send('/switch', { state: 'off', ends, proof: null }))).toEqual([409, 'proof_needed']);
  const proof = await own.sign(OrderChallenge.parse((await send('/switch/challenge', { ends }))[1]).challenge);
  expect((await send('/switch', { state: 'off', ends, proof }))[1]).toMatchObject({ done: true, switch: { on: false } });

  // Normal service: the same buy goes out again, once, and the stop is the one it was all along.
  b.clock.now = '2026-12-30T14:33:00Z';
  await tick(b.desk, b.account);
  expect((await order({ ...COIN, madeAt: b.clock.now }))[1]).toMatchObject({ outcome: 'sent' });
  expect([place.mock.calls.length, await open()]).toEqual([sent + 1, ['COIN/USD buy limit', 'NOVA sell stop']]);
  expect((await b.broker.openOrders()).find(o => o.type === 'stop')?.brokerOrderId).toBe(stop!.brokerOrderId);
  expect(await all('SELECT state, cause FROM switch_events WHERE account_id = ? ORDER BY rowid', b.account)).toEqual([{ state: 'on', cause: 'owner' }, { state: 'off', cause: 'owner' }]);
});
