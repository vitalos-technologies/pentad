#!/usr/bin/env node
// An export of the database, built up again (DAT-060, OPS-010). It never touches a database at Cloudflare, and needs none to be there.
//   node scripts/restore_export.mjs check preview|production [day]          builds it in memory here, counts every table, verifies the journal
//   node scripts/restore_export.mjs sql   preview|production <file> [day]   writes it as SQL, for a new and empty D1 database (docs/80-runbook.md)
// `day` is 2027-01-31, or 2027-01 for that month's; without it the newest is taken. A restored database starts with all trading stopped.
// This log is public (ADR-013): days, tables and counts only. The file holds everything the database holds: keep it out of the repository.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { london } from '../services/worker/src/run/schedule.ts';
import { restorable } from '../services/worker/src/storage/export.ts';
import { verifyJournal } from '../services/worker/src/storage/manifest.ts';
import { Stop, TARGETS, client, namesFor, root, run } from './cloudflare/lib.mjs';
import { readOnly } from './cloudflare/r2.mjs';
import { manifestsOf, verdict } from './verify_journal.mjs';

/** What a statement of the export is about, in our own words: SQLite's error can quote a text, and this log is public. */
const about = (sql, tables) => { const name = /^\s*(?:CREATE\s+\w+|INSERT\s+INTO)\s+"?(\w+)"?/i.exec(sql)?.[1]; return tables.has(name) ? `a statement about ${name}` : 'a statement'; };

/** The export as a database of its own, with its guards on. Every table is counted in the database and not in the file. */
export function rebuild(text) {
  const { statements, counts, madeAt } = restorable(text), db = new DatabaseSync(':memory:'), tables = new Set(Object.keys(counts));
  statements.forEach((s, k) => { try { db.exec(s); } catch { throw new Stop(`the export cannot be built up: ${about(s, tables)} failed, number ${k + 1} of ${statements.length}`); } });
  for (const [table, n] of Object.entries(counts)) {
    const there = db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
    if (there !== n) throw new Stop(`${table} has ${there} rows after the restore, and the export says ${n}`);
  }
  return { db, counts, madeAt };
}

/** The last row of a restore: all trading stopped, for every account. The export may be from before the Owner stopped it (RSK-020). */
export const stopAll = now => `INSERT INTO switch_events (id, account_id, state, cause, detail, created_at) SELECT 'restored:${now}:' || id, id, 'on', 'owner', 'The database was restored', '${now}' FROM accounts`;
export function stopped(db, now) {
  db.exec(stopAll(now));
  const { all, on } = db.prepare("SELECT COUNT(*) AS \"all\", COALESCE(SUM(EXISTS (SELECT 1 FROM v_switch_state s WHERE s.account_id = a.id AND s.state = 'on')), 0) AS \"on\" FROM accounts a").get();
  if (all !== on) throw new Stop('trading would not be stopped after the restore: do not use this file');
}

export const queryOf = db => async (sql, ...values) => db.prepare(sql).all(...values).map(r => ({ ...r }));

const before = (files, madeAt) => ({ ...files, list: async () => (await files.list()).filter(k => (/\d{4}-\d{2}-\d{2}/.exec(k)?.[0] ?? '') < london(Date.parse(madeAt)).date) });

/** Restores and verifies; says what it found. `files` are the journal's manifests, which are in R2 and not in the export. Those made after it are not its business. */
export async function drill(text, files, now = new Date().toISOString()) {
  const { db, counts, madeAt } = rebuild(text);
  try {
    const rows = Object.values(counts).reduce((a, b) => a + b, 0);
    const found = verdict(await verifyJournal(queryOf(db), before(files, madeAt), madeAt));
    stopped(db, now);
    return `the export of ${madeAt} restores: ${Object.keys(counts).length} tables, ${rows} rows. All trading is stopped in it. After it, ${found}`;
  } finally { db.close(); }
}

const DAILY = /^exports\/daily\/(\d{4}-\d{2}-\d{2})\.ndjson\.gz$/;
/** The export asked for, from what is in R2: the live database may be gone. */
export function keyFor(keys, day) {
  const days = keys.flatMap(k => DAILY.exec(k)?.[1] ?? []).sort();
  if (!day) { if (!days.length) throw new Stop('there is no export yet'); return `exports/daily/${days.at(-1)}.ndjson.gz`; }
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(day)) throw new Stop('a day is written 2027-01-31, and a month 2027-01');
  const key = `exports/${day.length === 7 ? 'monthly' : 'daily'}/${day}.ndjson.gz`;
  if (!keys.includes(key)) throw new Stop(`there is no export of ${day}. ${days.length ? `The daily ones go from ${days[0]} to ${days.at(-1)}` : 'There is no daily one'}`);
  return key;
}
export function unpacked(bytes) { try { return gunzipSync(bytes).toString('utf8'); } catch { throw new Stop('the export is damaged: it cannot be unpacked'); } }

/** For `check`, and for `sql` too, a pair that only reads this one bucket is enough (docs/80-runbook.md). Without it, the token from before. */
export function readerFor({ R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secret, CLOUDFLARE_ACCOUNT_ID: account }, withPair = readOnly, withToken = client) {
  if (Boolean(id) !== Boolean(secret) || (id && !account)) throw new Stop('R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and CLOUDFLARE_ACCOUNT_ID belong together: set all three');
  return id ? withPair({ account, id, secret }) : withToken();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const [what, target, ...rest] = process.argv.slice(2), out = what === 'sql' ? rest.shift() : undefined, [day, more] = rest;
  if (!['check', 'sql'].includes(what) || !TARGETS.includes(target) || (what === 'sql' && !out) || more) throw new Stop('usage: restore_export.mjs check <preview|production> [day]  or  sql <preview|production> <file> [day]');
  if (out && !path.relative(root, path.resolve(out)).startsWith('..')) throw new Stop('write the file outside this repository: it holds everything the database holds');
  const cf = readerFor(process.env), { bucket } = namesFor(target), now = new Date().toISOString();
  const bytes = await cf.object(bucket, keyFor(await cf.objects(bucket, 'exports/'), day));
  if (!bytes) throw new Stop('the export is not in R2 any more');
  const text = unpacked(bytes);
  console.log(await drill(text, manifestsOf(cf, bucket), now)); // never a file that was not tried
  if (what === 'sql') { fs.writeFileSync(out, `${[...restorable(text).statements, stopAll(now)].map(s => `${s};`).join('\n')}\n`, { mode: 0o600 }); console.log('Written. It is not in force anywhere yet: docs/80-runbook.md, "Restore the database".'); }
});
