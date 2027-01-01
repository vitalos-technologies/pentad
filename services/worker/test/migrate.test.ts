import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { migrate } from './migrate.ts';

const all = async (db: D1Database, sql: string): Promise<unknown[]> => (await db.prepare(sql).all()).results;

test('one batch leaves the database just as the library does, one migration after the other', async () => {
  // Not DB: setup.ts takes a guard away there.
  await applyD1Migrations(env.EMPTY, env.TEST_MIGRATIONS);
  await migrate(env.BATCHED, env.TEST_MIGRATIONS);
  const plain = async (db: D1Database): Promise<unknown[]> => (await all(db, "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY type, name"));
  const ours = await plain(env.BATCHED);
  expect(ours.length).toBeGreaterThan(100);
  expect(ours).toEqual(await plain(env.EMPTY));
  const names = 'SELECT id, name FROM d1_migrations ORDER BY id';
  expect(await all(env.BATCHED, names)).toEqual(await all(env.EMPTY, names));
  expect(await all(env.BATCHED, names)).toHaveLength(env.TEST_MIGRATIONS.length);
});

test('numbers that are missing are no fault, and a lower one that comes later is still applied (0019 to 0026 are kept for others)', async () => {
  const names = env.TEST_MIGRATIONS.map(m => m.name), late = { name: '0019_late.sql', queries: ['CREATE TABLE late (a TEXT)'] };
  expect(names).toContain('0027_intelligence.sql');
  await applyD1Migrations(env.SEEDED, env.TEST_MIGRATIONS);
  await applyD1Migrations(env.SEEDED, [...env.TEST_MIGRATIONS, late].sort((a, b) => (a.name < b.name ? -1 : 1)));
  expect((await all(env.SEEDED, 'SELECT name FROM d1_migrations ORDER BY id')).map(r => (r as { name: string }).name)).toEqual([...names, late.name]);
  expect(await all(env.SEEDED, 'SELECT * FROM late')).toEqual([]);
});

test('a migration that fails names itself, its statement and the reason', async () => {
  const bad = [{ name: '0001_fine.sql', queries: ['CREATE TABLE fine (a TEXT)'] }, { name: '0002_bad.sql', queries: ["INSERT INTO fine VALUES ('x')", 'INSERT INTO nowhere VALUES (1)'] }];
  await expect(migrate(env.BROKEN, bad)).rejects.toThrow(/^0002_bad\.sql, statement 2: .*no such table: nowhere[\s\S]*\nINSERT INTO nowhere VALUES \(1\)$/);
});
