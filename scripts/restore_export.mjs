#!/usr/bin/env node
// The newest export of the database, built up again (DAT-060, OPS-010). It never touches a database at Cloudflare.
//   node scripts/restore_export.mjs check preview|production            builds it in memory here, counts every table, verifies the journal
//   node scripts/restore_export.mjs sql   preview|production <file>     writes it as SQL, for a new and empty D1 database (docs/80-runbook.md)
// This log is public (ADR-013): days, tables and counts only. The file holds everything the database holds: keep it out of the repository.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { restorable } from '../services/worker/src/storage/export.ts';
import { london } from '../services/worker/src/run/schedule.ts';
import { verifyJournal } from '../services/worker/src/storage/manifest.ts';
import { Stop, TARGETS, client, namesFor, root, run } from './cloudflare/lib.mjs';
import { manifestsOf, readerOf, verdict } from './verify_journal.mjs';

/** The export as a database of its own, with its guards on. Every table is counted in the database and not in the file. */
export function rebuild(text) {
  const { statements, counts, madeAt } = restorable(text), db = new DatabaseSync(':memory:');
  for (const s of statements) db.exec(s);
  for (const [table, n] of Object.entries(counts)) {
    const there = db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
    if (there !== n) throw new Stop(`${table} has ${there} rows after the restore, and the export says ${n}`);
  }
  return { db, counts, madeAt };
}

export const queryOf = db => async (sql, ...values) => db.prepare(sql).all(...values).map(r => ({ ...r }));

const before = (files, madeAt) => ({ ...files, list: async () => (await files.list()).filter(k => (/\d{4}-\d{2}-\d{2}/.exec(k)?.[0] ?? '') < london(Date.parse(madeAt)).date) });

/** Restores and verifies; says what it found. `files` are the journal's manifests, which are in R2 and not in the export. Those made after it are not its business. */
export async function drill(text, files) {
  const { db, counts, madeAt } = rebuild(text);
  try {
    const rows = Object.values(counts).reduce((a, b) => a + b, 0);
    return `the export of ${madeAt} restores: ${Object.keys(counts).length} tables, ${rows} rows. After it, ${verdict(await verifyJournal(queryOf(db), before(files, madeAt), madeAt))}`;
  } finally { db.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const [what, target, out] = process.argv.slice(2);
  if (!['check', 'sql'].includes(what) || !TARGETS.includes(target) || (what === 'sql') !== Boolean(out)) throw new Stop('usage: restore_export.mjs check <preview|production>  or  sql <preview|production> <file>');
  if (out && !path.relative(root, path.resolve(out)).startsWith('..')) throw new Stop('write the file outside this repository: it holds everything the database holds');
  const cf = client(), { database, bucket } = namesFor(target);
  const found = (await cf.list('d1/database')).find(d => d.name === database);
  if (!found) throw new Stop(`there is no database called ${database}. Run the provision workflow first.`);
  const [last] = await readerOf(cf, found.uuid)("SELECT note FROM job_runs WHERE step = 'export' AND ok = 1 ORDER BY rowid DESC LIMIT 1");
  const key = /^exports\/daily\/\d{4}-\d{2}-\d{2}\.ndjson\.gz/.exec(last?.note ?? '')?.[0];
  if (!key) throw new Stop('there is no export yet');
  const bytes = await cf.object(bucket, key);
  if (!bytes) throw new Stop('the newest export is not in R2');
  const text = gunzipSync(bytes).toString('utf8');
  console.log(await drill(text, manifestsOf(cf, bucket))); // never a file that was not tried
  if (what === 'sql') { fs.writeFileSync(out, `${restorable(text).statements.map(s => `${s};`).join('\n')}\n`, { mode: 0o600 }); console.log('Written. It is not in force anywhere yet: docs/80-runbook.md, "Restore the database".'); }
});
