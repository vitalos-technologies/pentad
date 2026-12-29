#!/usr/bin/env node
// Runs Wrangler for a deploy and shows only what may stand in a public log (ADR-013). When a permission is missing,
// Wrangler looks up who is signed in and prints the account's name, which can be an email address, and what else it finds.
//   node scripts/cloudflare/wrangler.mjs <arguments>     from services/worker
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { givesAway } from '../secret_rules.mjs';

/** Everything from here on is about the person who is signed in, or is a stack of file names. */
const ABOUT_THE_ACCOUNT = /authenticating Wrangler via|Getting User settings|You are logged in|error handler also failed|Account Name|Membership roles/i;

/** The part of Wrangler's output that a public log may show. */
export function mayShow(output) {
  const lines = [];
  // eslint-disable-next-line no-control-regex
  for (const line of output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)) {
    if (ABOUT_THE_ACCOUNT.test(line)) { lines.push('(the rest is about the account and is not shown here)'); break; }
    if (!line.trim() || /^\s+at |Logs were written to/.test(line)) continue;
    const plain = line.replace(/https?:\/\/[^\s)]+/g, '<address>').replace(/[\w-]+(?:\.[\w-]+)*\.workers\.dev/g, '<address>').replace(/\b[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b/gi, '<id>');
    lines.push(givesAway(plain) ? '(a line that looked private is not shown here)' : plain);
  }
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const child = spawn('pnpm', ['exec', 'wrangler', ...process.argv.slice(2)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { output += text; });
  const status = await new Promise(resolve => { child.on('error', () => resolve(1)); child.on('close', resolve); });
  console.log(mayShow(output));
  process.exit(status ?? 1);
}
