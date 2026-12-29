import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { seedSql } from '../../packages/db/seed.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../packages/db/migrations');
test('the sample data goes in twice and is there once', () => {
  const db = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(dir).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  const count = () => ['accounts', 'universe_members', 'watchlist_items', 'runs', 'run_events', 'equity_snapshots'].map(t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);
  for (let k = 0; k < 2; k++) { db.exec(seedSql('preview')); assert.deepEqual(count(), [1, 7, 5, 1, 1, 1]); }
  const e = db.prepare('SELECT * FROM equity_snapshots').get();
  assert.equal(e.cash_cents + e.invested_cents, e.value_cents);
});
test('production is never seeded', () => { for (const t of ['production', '', undefined, 'prod']) assert.throws(() => seedSql(t), /only a local or preview/); });
