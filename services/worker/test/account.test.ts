// ADR-007, CMP-001: one account, made once, from OWNER_EMAIL.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { ensureAccount } from '../src/storage/account.ts';
import { OWNER, makeEnv } from './helpers.ts';

const rows = async (): Promise<unknown[]> => (await bindings.DB.prepare('SELECT id, owner_email FROM accounts').all()).results;
beforeEach(async () => { await bindings.DB.prepare('DELETE FROM accounts').run(); vi.restoreAllMocks(); });

test('made once, also when two ask at the same moment', async () => {
  const [a, b] = await Promise.all([ensureAccount(makeEnv()), ensureAccount(makeEnv())]);
  expect(a).toBe(b);
  expect(await ensureAccount(makeEnv())).toBe(a);
  expect(await rows()).toEqual([{ id: a, owner_email: OWNER }]);
});
test('a changed address makes no second account and is logged without either address', async () => {
  const id = await ensureAccount(makeEnv());
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  expect(await ensureAccount(makeEnv({ OWNER_EMAIL: OWNER.toUpperCase() }))).toBe(id);
  expect(warn).not.toHaveBeenCalled();
  expect(await ensureAccount(makeEnv({ OWNER_EMAIL: 'other@example.invalid' }))).toBe(id);
  expect(warn).toHaveBeenCalledOnce();
  expect(String(warn.mock.calls[0])).not.toMatch(/@|example/);
  expect(await rows()).toHaveLength(1);
});
test('without an address there is no account', async () => {
  await expect(ensureAccount(makeEnv({ OWNER_EMAIL: '' }))).rejects.toThrow('OWNER_EMAIL is not set');
  expect(await rows()).toEqual([]);
});
