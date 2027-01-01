// ADR-018, section 3: no device left, or no paper left. SEC-015.
import { Hono } from 'hono';
import { writeCode } from '@pentad/core/recovery-code';
import runbook from '../../../../docs/80-runbook.md?raw';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ErrorBody, NewCode, OrderChallenge, PasskeyChallenge, Passkeys } from '@pentad/shared/schemas';
import type { App } from '../../src/env.ts';
import { idempotent } from '../../src/idempotency.ts';
import { passkeys } from '../../src/routes/passkeys.ts';
import { ask, makeEnv, serveKeys } from '../helpers.ts';
import { phone, setState, type Phone } from '../passkeys.ts';
import { all, db, pid } from './bench.ts';

const ORIGIN = 'https://pentad-preview.example.workers.dev', START = Date.parse('2026-12-29T10:00:00Z'), HOUR = 3_600_000;
const raw = makeEnv().RAW, app = new Hono<App>().use('*', idempotent).route('/api/passkeys', passkeys);
const at = (hours: number, ms = 0): void => { vi.setSystemTime(new Date(START + hours * HOUR + ms)); };
beforeEach(async () => {
  serveKeys();
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  const id = pid();
  await db.batch([db.prepare('DELETE FROM accounts'), db.prepare('INSERT INTO accounts (id, owner_email, created_at) VALUES (?, ?, ?)').bind(id, 'owner@example.invalid', '2026-01-01T00:00:00Z')]);
  await setState(raw, 'no');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const send = async (path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<[number, unknown]> => {
  await db.prepare('DELETE FROM idempotency_keys').run(); // ten a minute has its own test
  const res = await ask(`/api/passkeys${path}`, { app, method, headers: { 'idempotency-key': pid().padEnd(16, 'x'), origin: ORIGIN }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}), env: makeEnv({ DATA_SOURCE: 'live' }) });
  return [res.status, await res.json()];
};
const code = ([status, body]: [number, unknown]): [number, string] => [status, ErrorBody.parse(body).error.code];
const state = async (): Promise<Passkeys> => Passkeys.parse((await send(''))[1]);
const begin = async (kind: 'passkey' | 'code' = 'passkey'): Promise<PasskeyChallenge> => PasskeyChallenge.parse((await send('/challenge', { with: kind }))[1]);
const reset = (typed: string): Promise<[number, unknown]> => send('/reset', { code: typed });
const typeBack = (typed: string): Promise<[number, unknown]> => send('/code/confirm', { code: typed });
/** A new passkey by the code, while a reset is open. */
const enter = async (p: Phone, typed: string | null): Promise<[number, unknown]> => send('', { ...await p.make(await begin('code'), 'New phone'), code: typed });
/** The Owner's phone and the paper with its code. */
const owner = async (): Promise<{ own: Phone; paper: string }> => {
  const own = await phone(ORIGIN), made = NewCode.parse((await send('', await own.make(await begin(), 'Phone')))[1]);
  expect((await typeBack(made.new_code))[0]).toBe(200);
  return { own, paper: made.new_code };
};
/** A new code without a new passkey. */
const renew = async (own: Phone): Promise<string> => NewCode.parse((await send('/code', { proof: await own.sign(OrderChallenge.parse((await send('/code/challenge', {}))[1]).challenge) }))[1]).new_code;
const titles = async (): Promise<string[]> => (await all<{ title: string }>("SELECT title FROM notifications WHERE account_id = (SELECT id FROM accounts) ORDER BY rowid")).map(n => n.title);

test('no device left: the code, a day, and for a day one new passkey, which uses the code up and brings another', async () => {
  const { own, paper } = await owner(), next = await phone(ORIGIN);
  expect(code(await send('/challenge', { with: 'code' }))).toEqual([409, 'no_reset']);
  expect(Passkeys.parse((await reset(` ${paper.toLowerCase()} `))[1]).reset).toEqual({ asked_at: '2026-12-29T10:00:00.000Z', opens_at: '2026-12-30T10:00:00.000Z', closes_at: '2026-12-31T10:00:00.000Z' });
  at(23);
  expect(Passkeys.parse((await reset(paper))[1]).reset).toMatchObject({ asked_at: '2026-12-29T10:00:00.000Z' }); // a second start moves nothing
  at(24, -60_000);
  expect(code(await send('/challenge', { with: 'code' }))).toEqual([409, 'no_reset']);
  // The passkey he has works on all the while.
  expect((await begin()).prove?.passkey_ids).toEqual([own.id]);
  at(24);
  const asked = await begin('code');
  expect([asked.prove, asked.existing_ids]).toEqual([null, [own.id]]);
  const made = await next.make(asked, 'New phone');
  for (const [typed, why] of [[null, [409, 'proof_needed']], ['0'.repeat(26), [422, 'wrong_code']], ['not a code', [422, 'wrong_code']]] as const) expect(code(await send('', { ...made, code: typed })), String(typed)).toEqual(why);
  const entered = NewCode.parse((await send('', { ...made, code: paper }))[1]);
  expect(entered).toMatchObject({ reset: null, code: false, passkeys: [{ name: 'Phone' }, { name: 'New phone' }] });
  // Shut again, and the old paper is worth nothing.
  expect(code(await send('/challenge', { with: 'code' }))).toEqual([409, 'no_reset']);
  expect(code(await reset(paper))).toEqual([422, 'wrong_code']);
  await typeBack(entered.new_code);
  expect((await reset(entered.new_code))[0]).toBe(200);
  expect(await titles()).toEqual(['Passkey added', 'Recovery code set', 'Passkey reset asked for', 'A wrong recovery code', 'Passkey added', 'New recovery code', 'Passkey reset asked for']);
  // The first code replaced none, the second one did. Newest first.
  expect((await state()).notices.filter(n => n.kind === 'code').map(n => n.text)).toEqual(['A new recovery code is in force. The one before no longer works.', 'Your recovery code is in force. Keep it where you can get at it without this device.']);
});

test('the door is open to the last moment of the second day, and shut after it; the same code starts another', async () => {
  const { paper } = await owner();
  await reset(paper);
  at(48, 1);
  expect([(await state()).reset, code(await send('/challenge', { with: 'code' }))]).toEqual([null, [409, 'no_reset']]);
  await reset(paper);
  at(96);
  expect((await enter(await phone(ORIGIN), paper))[0]).toBe(200);
});

test('a passkey asked for in time and made too late is refused', async () => {
  const { paper } = await owner(), next = await phone(ORIGIN);
  await reset(paper);
  at(48, -60_000);
  const made = await next.make(await begin('code'), 'New phone');
  at(48, 1);
  expect(code(await send('', { ...made, code: paper }))).toEqual([409, 'no_reset']);
});

test('cancelled without a passkey, a code or an answer from R2: nothing opens, and the same code starts the next', async () => {
  const { own, paper } = await owner();
  await send(`/${own.id}`, undefined, 'DELETE'); // no passkey at all
  await reset(paper);
  await raw.delete('passkeys/state.json');
  expect((await send('/reset', undefined, 'DELETE'))[0]).toBe(200);
  await setState(raw, 'yes');
  expect(await state()).toMatchObject({ reset: null, code: true, notices: expect.arrayContaining([expect.objectContaining({ kind: 'reset', text: 'A passkey reset was cancelled.' })]) });
  at(24);
  expect(code(await send('/challenge', { with: 'code' }))).toEqual([409, 'no_reset']);
  expect((await send('/reset', undefined, 'DELETE'))[0]).toBe(200); // nothing to cancel is no error
  await reset(paper);
  at(48);
  expect((await enter(await phone(ORIGIN), paper))[0]).toBe(200);
});

test('a reset can be called off in its second day too, while its door is open', async () => {
  const { paper } = await owner();
  await reset(paper);
  at(30);
  const made = await (await phone(ORIGIN)).make(await begin('code'), 'Stranger');
  expect(Passkeys.parse((await send('/reset', undefined, 'DELETE'))[1]).reset).toBeNull();
  expect(code(await send('', { ...made, code: paper }))).toEqual([409, 'no_reset']);
  expect(code(await send('/challenge', { with: 'code' }))).toEqual([409, 'no_reset']);
});

test('a hundred wrong codes shut nothing, are counted, and tell the Owner once a day', async () => {
  const { paper } = await owner();
  for (let i = 0; i < 100; i++) { at(0, i * 60_000); expect((await reset(String(i).padStart(26, '0')))[0]).toBe(422); } // over an hour and a half
  expect(await all("SELECT COUNT(*) AS n FROM owner_actions WHERE action = 'wrong_code' AND account_id = (SELECT id FROM accounts)")).toEqual([{ n: 100 }]);
  at(24);
  await reset('x');
  expect((await titles()).filter(t => t === 'A wrong recovery code')).toHaveLength(2);
  expect((await reset(paper))[0]).toBe(200);
}, 30_000);

test('a new code without a new passkey takes a proof for that; the old one works until the new one is typed back, and then no more', async () => {
  const { own, paper } = await owner();
  expect(code(await send('/code', { proof: await own.sign((await begin()).prove!.challenge) }))).toEqual([401, 'proof_wrong']); // a proof for adding a passkey
  const never = await renew(own);
  expect(code(await reset(never))).toEqual([422, 'wrong_code']);
  expect((await reset(paper))[0]).toBe(200);
  await send('/reset', undefined, 'DELETE');
  const newest = await renew(own);
  expect(code(await typeBack(never))).toEqual([422, 'wrong_code']); // only the newest is compared
  expect((await typeBack(newest))[0]).toBe(200);
  for (const old of [paper, never]) expect(code(await reset(old))).toEqual([422, 'wrong_code']);
  expect((await reset(newest))[0]).toBe(200);
});

test('a reset started with a paper that has been replaced since makes no passkey, cancelled or not', async () => {
  const { own, paper } = await owner(), stranger = await phone(ORIGIN);
  await reset(paper);
  const shown = await renew(own);
  expect((await state()).reset).not.toBeNull(); // not typed back yet: the old paper still counts
  await typeBack(shown);
  expect((await state()).reset).toBeNull();
  at(24);
  expect(code(await send('/challenge', { with: 'code' }))).toEqual([409, 'no_reset']);
  await reset(shown);
  at(48);
  const made = await stranger.make(await begin('code'), 'Stranger');
  expect(code(await send('', { ...made, code: paper }))).toEqual([422, 'wrong_code']);
  expect((await send('', { ...made, code: shown }))[0]).toBe(200);
});

test('after a restore no code and no running reset counts, until a code of the new generation is put in by hand', async () => {
  const { paper } = await owner();
  await reset(paper);
  await setState(raw, 'yes', 2);
  at(24);
  expect(await state()).toMatchObject({ standing: 'restored', code: false, reset: null });
  expect([code(await reset(paper)), code(await send('/challenge', { with: 'code' }))]).toEqual([[422, 'wrong_code'], [409, 'no_reset']]);
});

test('the repair by hand, as the runbook writes it: a code made in a browser and put in with its hash starts a reset', async () => {
  const js = /```js\n([\s\S]*?)```/.exec(runbook)![1]!, sql = /```sql\n([\s\S]*?)```/.exec(runbook)![1]!;
  await owner();
  await setState(raw, 'yes', 3); // the database came back from a backup
  const [, l, words] = /const L = '(\w+)'[\s\S]*?(console\.log[\s\S]*)/.exec(js)!;
  expect([l, words]).toEqual(['0123456789ABCDEFGHJKMNPQRSTVWXYZ', expect.stringContaining('hash:')]);
  // The same steps as the page's lines: nothing here may run text as code. The lines themselves run in a browser, on the app's own page (apps/web/test/app.browser.mjs).
  const made = writeCode(crypto.getRandomValues(new Uint8Array(16))), plain = made.replaceAll('-', '');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain)))].map(x => x.toString(16).padStart(2, '0')).join('');
  for (const line of sql.trim().split('\n')) expect((await db.prepare(line.trim().replaceAll('HASH', hash).replaceAll('GENERATION', '3')).run()).meta.changes).toBe(1);
  expect((await reset(made))[0]).toBe(200);
  at(24);
  expect((await enter(await phone(ORIGIN), made))[0]).toBe(200);
  expect(await state()).toMatchObject({ standing: 'ok', passkeys: [{ name: 'New phone' }] });
});

test('the same proof for a new code sent twice at once: one code, and the other tap is told to try again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { own } = await owner(), proof = await own.sign(OrderChallenge.parse((await send('/code/challenge', {}))[1]).challenge);
  const answers = await Promise.all([send('/code', { proof }), send('/code', { proof })]);
  expect(answers.map(([status]) => status).sort()).toEqual([200, 409]);
  expect(code(answers.find(([status]) => status === 409)!)).toEqual([409, 'busy']);
  expect(await all('SELECT 1 FROM passkey_codes WHERE account_id = (SELECT id FROM accounts)')).toHaveLength(2); // the first one, and one more
});

test('the code is in no row, no notice and no log, whatever is done with it', async () => {
  const said: string[] = [];
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => { said.push(a.join(' ')); });
  const { own, paper } = await owner(), second = await renew(own);
  await reset(paper);
  await reset(second);
  await typeBack(second);
  const { results: tables } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>();
  const kept = said.join('\n') + (await Promise.all(tables.map(async t => JSON.stringify(await all(`SELECT * FROM ${t.name}`))))).join('\n');
  for (const c of [paper, second]) for (const text of [c, c.replaceAll('-', '')]) expect(kept.toUpperCase().includes(text)).toBe(false);
});
