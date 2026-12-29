#!/usr/bin/env node
// Runs Wrangler for a deploy and shows only what may stand in a public log (ADR-013). When a permission is missing,
// Wrangler looks up who is signed in and prints the account's name, which can be an email address, and what else it finds.
// So only lines known to be harmless are shown, and the rest is counted.
//   node scripts/cloudflare/wrangler.mjs <arguments>     from services/worker
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The only lines a public log shows, once addresses and ids are out of them. Names in them are ours and no one else's.
const OURS = 'pentad(?:-preview|-prod)?(?:-[a-z-]+)?';
const SHOWN = [
  /^│ \d{4}_\w+\.sql +│(?: \S+ +│)?$/u,
  /^✨ Success! Uploaded \d+ files? \([\d.]+ sec\)$/, /^Uploaded \d+ of \d+ assets?$/, /^Total Upload: [\d.]+ KiB \/ gzip: [\d.]+ KiB$/, /^Worker Startup Time: \d+ ms$/,
  new RegExp(`^(?:Uploaded|Deployed) ${OURS}(?: triggers)? \\([\\d.]+ sec\\)$`), /^ {2}schedule: [\d*/, ]+$/, new RegExp(`^ {2}workflow: ${OURS}$`), /^Current Version ID: (?:<id>|null)$/,
  /^No migrations to apply!$/, /^✘ \[ERROR\] Migration \d{4}_\w+\.sql failed with the following errors:$/, /^. Executed \d+ (?:command|queries) in [\d.]+ ?ms$/u,
  new RegExp(`^✘ \\[ERROR\\] Trigger configuration for "${OURS}" was only partially updated:$`), /^ *(?:Workflows|Cron schedules):$/, /^ *Successful trigger changes were not rolled back\.$/,
  new RegExp(`^(?:✘ \\[ERROR\\] | *- (?:Workflow "${OURS}": )?)A request to the Cloudflare API \\(/accounts/<id>/[\\w/<>-]+\\) failed\\.$`),
];
/** The error's number, without the words beside it: those are Cloudflare's and could quote anything. */
const CODE = /\[code: (\d+)\]$/;

/** The part of Wrangler's output that a public log may show. A line nobody knows is counted, never shown. */
export function mayShow(output) {
  const lines = [];
  let hidden = 0;
  // eslint-disable-next-line no-control-regex
  for (const line of output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const plain = line.trimEnd().replace(/\b[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b/gi, '<id>');
    const code = CODE.exec(plain)?.[1];
    if (SHOWN.some(known => known.test(plain))) lines.push(plain);
    else if (code) lines.push(`  [code: ${code}]`);
    else hidden++;
  }
  if (hidden) lines.push(`(${hidden} ${hidden === 1 ? 'line' : 'lines'} not shown)`);
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const child = spawn('pnpm', ['exec', 'wrangler', ...process.argv.slice(2)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { output += text; });
  const status = await new Promise(resolve => { child.on('error', () => resolve(1)); child.on('close', resolve); });
  const shown = mayShow(output);
  console.log(shown);
  if (status !== 0 && !shown.includes('[ERROR]')) console.log('Wrangler failed, in words this filter does not know. Add its line to scripts/cloudflare/wrangler.mjs if it may be public.');
  process.exit(status ?? 1);
}
