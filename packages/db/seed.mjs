#!/usr/bin/env node
// The mockup's sample data for a local or preview database (DBS-008). Prints SQL that can be run any number of times.
//   node packages/db/seed.mjs local|preview > seed.sql
// Production is never seeded: it is refused by name, and there is no option to override that.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const demo = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../shared/fixtures/demo.json'), 'utf8'));
const quote = v => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
const cents = v => Math.round(v * 100);

export function seedSql(target) {
  if (target !== 'local' && target !== 'preview') throw new Error(`only a local or preview database takes sample data, not ${target}`);
  const at = demo.meta.as_of, date = at.slice(0, 10), account = 'demo', p = demo.portfolio;
  const rows = [
    ['accounts', { id: account, owner_email: 'sample@example.invalid', created_at: at }],
    ...Object.entries(demo.assets).map(([symbol, a], k) => ['universe_members', {
      id: `demo-${symbol}`, universe_version: 'demo', symbol, name: a.name, asset_class: a.class, grp: a.class === 'crypto' ? 'crypto' : 'us', rank: k + 1, qty_step: '0.001', valid_from: at,
    }]),
    ...demo.watchlist.items.map(({ symbol }, k) => ['watchlist_items', { account_id: account, slot: k + 1, symbol, updated_at: at }]),
    ['runs', { id: 'demo-run', account_id: account, london_date: date, us_session_date: date, universe_version: 'demo', rules_hash: 'demo', prompt_version: 'demo', created_at: at }],
    ['run_events', { id: 'demo-run-complete', run_id: 'demo-run', status: demo.run.status, created_at: at }],
    ['equity_snapshots', {
      id: 'demo-equity', account_id: account, taken_at: at, session_date: date, reason: 'demo', value_cents: cents(p.value), cash_cents: cents(p.cash), invested_cents: cents(p.invested), benchmark_cents: cents(demo.equity.benchmark.at(-1)),
      positions_json: JSON.stringify(p.holdings.map(h => ({ symbol: h.symbol, qty: String(h.qty), value_cents: cents(h.value) }))), created_at: at,
    }],
  ];
  // Fixed ids, and each row only when it is not there: the journal refuses a row that clashes, even to ignore it.
  const id = ([table, row]) => (table === 'watchlist_items' ? ['account_id', 'slot'] : ['id']).map(k => `${k} = ${quote(row[k])}`).join(' AND ');
  return rows.map(r => `INSERT INTO ${r[0]} (${Object.keys(r[1]).join(', ')}) SELECT ${Object.values(r[1]).map(quote).join(', ')} WHERE NOT EXISTS (SELECT 1 FROM ${r[0]} WHERE ${id(r)});`).join('\n') + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(seedSql(process.argv[2]));
