#!/usr/bin/env node
// verify-journal (JRN-003): works the chain of manifests out again, and every journal row with it, and fails on any difference.
//   node scripts/verify_journal.mjs preview | production
// This log is public (ADR-013): days, tables and counts only. A row's id can name a holding, so ids are never printed.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOLDER, verifyJournal } from '../services/worker/src/storage/manifest.ts';
import { Stop, TARGETS, client, namesFor, run } from './cloudflare/lib.mjs';

/** What to print, or an error that says where it breaks. No manifest at all is no pass. */
export function verdict({ manifests, rows, seals, waiting, faults }) {
  if (faults.length) {
    const by = new Map();
    for (const f of faults) { const where = `${f.date} ${f.table ?? 'manifest'}: ${f.what}`; by.set(where, (by.get(where) ?? 0) + 1); }
    throw new Stop(`the journal does not add up, ${faults.length} times:\n${[...by].map(([where, n]) => `  ${where}${n > 1 ? ` (${n} times)` : ''}`).join('\n')}`);
  }
  if (!manifests) throw new Stop('there is no manifest yet: no evening run has finished');
  return `the journal adds up: ${manifests} manifests, ${rows} rows, ${waiting} rows wait for the next one. The last seals, to compare with the evening's messages on the phone:\n${seals.map(s => `  ${s.date}  ${s.start}`).join('\n')}`;
}

/** One SELECT at a time: the token it goes with could write as well. */
export const readerOf = (cf, database) => async (sql, ...params) => {
  if (typeof sql !== 'string' || !/^SELECT\s[^;]*$/.test(sql)) throw new Stop('verify-journal only reads');
  return (await cf.request('POST', `d1/database/${database}/query`, { sql, params }))[0].results;
};

/** The manifests' files, in R2. */
export const manifestsOf = (cf, bucket) => ({ read: async key => (await cf.object(bucket, key))?.toString('utf8') ?? null, list: () => cf.objects(bucket, FOLDER) });

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const target = process.argv[2];
  if (!TARGETS.includes(target)) throw new Stop(`usage: verify_journal.mjs ${TARGETS.join(' | ')}`);
  const cf = client(), { database, bucket } = namesFor(target);
  const found = (await cf.list('d1/database')).find(d => d.name === database);
  if (!found) throw new Stop(`there is no database called ${database}. Run the provision workflow first.`);
  console.log(verdict(await verifyJournal(readerOf(cf, found.uuid), manifestsOf(cf, bucket), new Date().toISOString())));
});
