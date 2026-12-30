#!/usr/bin/env node
// APP-011: how much JavaScript the app's first page loads, compressed, the file of the heaviest screen included: any screen can be the first one opened. `pnpm run gate:bundle` builds the app, then runs this.
//   node scripts/first_load.mjs [folder of the built app]
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readGate } from '../gates/repo.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** These scripts and what they import at once, with the size of each. */
function withImports(dist, names) {
  const waiting = [...names], files = new Map();
  while (waiting.length) {
    const name = waiting.pop();
    if (files.has(name)) continue;
    const code = fs.readFileSync(path.join(dist, name));
    files.set(name, gzipSync(code).length);
    for (const m of code.toString().matchAll(/(?:\bimport|\bfrom)\s*"([^"]+\.js)"/g)) waiting.push(path.posix.join(path.posix.dirname(name), m[1]));
  }
  return files;
}
const sum = files => [...files.values()].reduce((a, b) => a + b, 0);

/**
 * `files` and `bytes`: what the page asks for by itself, which are the scripts it names and what they import at once. `most`: the same with the
 * heaviest of the files that are imported later, as when a notification opens that screen.
 */
export function firstLoad(dist) {
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const named = [...html.matchAll(/<(?:script|link)\b[^>]*>/g)].map(m => m[0]).filter(t => /^<script/.test(t) || /rel="modulepreload"/.test(t)).map(t => /(?:src|href)="([^"]+)"/.exec(t)?.[1]).filter(Boolean);
  const files = withImports(dist, named);
  const later = [...files.keys()].flatMap(name => [...fs.readFileSync(path.join(dist, name), 'utf8').matchAll(/\bimport\(\s*["'`]([^"'`]+\.js)["'`]/g)].map(m => path.posix.join(path.posix.dirname(name), m[1])));
  const most = later.map(name => ({ name, bytes: sum(withImports(dist, [...files.keys(), name])) })).reduce((a, b) => (b.bytes > a.bytes ? b : a), { name: null, bytes: sum(files) });
  return { files: [...files.keys()], bytes: sum(files), most };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const limit = Number(process.env.GATE_JS_GZIP_MAX_KB ?? readGate(path.join(root, 'gates/phase-6.yaml')).thresholds.js_gzip_max_kb);
  const { files, bytes, most } = firstLoad(process.argv[2] ?? path.join(root, 'apps/web/dist')), kb = most.bytes / 1000;
  console.log(`The first page loads ${(bytes / 1000).toFixed(1)} KB of JavaScript in ${files.length} file(s)${most.name ? `, and ${kb.toFixed(1)} KB with ${path.basename(most.name)}, the heaviest screen` : ''}; the limit is ${limit} KB.`);
  if (!files.length || !(kb < limit)) { console.error('FAILED: over the limit, or no script found.'); process.exit(1); }
}
