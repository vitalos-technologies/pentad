// `GET /api/security` (APP-245): how the passkeys and the recovery code stand, and nothing by which one could be known.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Security } from '@pentad/shared/schemas';
import type { App } from '../src/env.ts';
import { security } from '../src/routes/security.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';
import { setState } from './passkeys.ts';
import { bench, db, pid, type Bench } from './broker/bench.ts';

const HOST = 'pentad-preview.example.workers.dev', raw = makeEnv().RAW, at = (minute: number): string => `2026-12-20T10:${String(minute).padStart(2, '0')}:00.000Z`;
const app = new Hono<App>().get('/security', security);
const text = async (): Promise<string> => (await app.request(`https://${HOST}/security`, {}, makeEnv({ DATA_SOURCE: 'live' }))).text();
const get = async (): Promise<Security> => Security.parse(JSON.parse(await text()));
beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await db.prepare('DELETE FROM accounts').run(); await setState(raw, 'yes'); });

const start = async (): Promise<Bench> => { const b = await bench(); await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' }); return b; };
const key = async (b: Bench, name: string, over: Record<string, string | number> = {}): Promise<string> => { const id = pid(); await b.insert('passkeys', { id, account_id: b.account, host: HOST, public_key: 'PUBLIC', name, generation: 1, created_at: at(0), ...over }); return id; };
/** A true use: a question of ours, and the passkey that answered it. */
const use = async (b: Bench, passkey: string, purpose: string, minute: number): Promise<string> => {
  const id = pid(), later = purpose === 'accept' || purpose === 'code', subject = purpose === 'confirm' || purpose === 'resume' ? { subject_id: 'SUBJECT' } : {}, terms = purpose === 'confirm' || purpose === 'accept' ? { terms_hash: 'TERMS' } : {};
  await b.insert(later ? 'passkey_questions' : 'passkey_challenges', { id, account_id: b.account, purpose, ...subject, ...terms, mode: 'paper', host: HOST, generation: 1, expires_at: at(59), created_at: at(minute) });
  await b.insert('passkey_uses', { id: pid(), challenge_id: id, passkey_id: passkey, sign_count: 7, created_at: at(minute) });
  return id;
};
/** Only the first is made without an older one's yes. */
const another = async (b: Bench, name: string, by: string): Promise<string> => key(b, name, { via: await use(b, by, 'add', 1), created_at: at(1) });
const code = async (b: Bench, minute: number, typed: number | null): Promise<void> => {
  const id = pid();
  await b.insert('passkey_codes', { id, account_id: b.account, code_hash: `HASH-${id}`, generation: 1, created_at: at(minute) });
  if (typed !== null) await b.insert('passkey_codes_typed', { id: pid(), code_id: id, created_at: at(typed) });
};

test('APP-245: before there is an account, and with none set up, nothing is made up', async () => {
  expect(await get()).toMatchObject({ sample: false, passkeys: [], code_since: null, code_waits: false });
  await start();
  expect(await get()).toMatchObject({ standing: 'ok', passkeys: [], code_since: null, code_waits: false });
});

test('APP-245: each passkey with its newest use, by a word from the list; a removed one, and one of another account, is not there', async () => {
  const b = await start(), phone = await key(b, 'Phone'), old = await another(b, 'Old phone', phone);
  await another(b, 'Never used', phone);
  await key(b, 'Not mine', { account_id: 'someone-else' });
  await use(b, old, 'add', 1);
  await b.insert('passkey_removals', { id: pid(), passkey_id: old, created_at: at(1) });
  const last = async (): Promise<unknown> => (await get()).passkeys.map(k => [k.name, k.last_used?.for, k.last_used?.at]);
  for (const [k, [purpose, word]] of [['confirm', 'order'], ['accept', 'figures'], ['resume', 'resume'], ['code', 'code'], ['add', 'passkey']].entries()) {
    await use(b, phone, purpose!, k + 2);
    expect(await last(), purpose).toEqual([['Phone', word, at(k + 2)], ['Never used', undefined, undefined]]);
  }
});

test('APP-245: a recovery code counts from the day it was typed back, and a newer one that never was is told apart', async () => {
  const b = await start();
  await key(b, 'Phone');
  await code(b, 1, null);
  expect(await get()).toMatchObject({ code_since: null, code_waits: true });
  await code(b, 2, 5);
  expect(await get()).toMatchObject({ code_since: at(5), code_waits: false });
  await code(b, 6, null);
  expect(await get()).toMatchObject({ code_since: at(5), code_waits: true });
});

test('APP-245: after a restored backup none counts', async () => {
  const b = await start();
  await key(b, 'Phone'); await code(b, 1, 2);
  await setState(raw, 'yes', 2);
  expect(await get()).toMatchObject({ standing: 'restored', passkeys: [], code_since: null });
  await raw.delete('passkeys/state.json');
  expect(await get()).toMatchObject({ standing: 'unknown', passkeys: [] });
});

test('APP-245: no id, key, counter, code or hash leaves it, and the sample is one', async () => {
  const b = await start(), phone = await key(b, 'Phone');
  await use(b, phone, 'confirm', 3); await code(b, 4, 5);
  const said = await text();
  expect(said).toContain('Phone');
  expect(said).not.toMatch(new RegExp(`${phone}|PUBLIC|HASH|TERMS|SUBJECT|sign_count|"id"|${HOST}`));
  expect(Security.parse(await (await ask('/api/security')).json())).toMatchObject({ sample: true });
});
