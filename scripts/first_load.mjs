#!/usr/bin/env node
// APP-011: how much JavaScript the app's first page loads, compressed. `pnpm run gate:bundle` builds the app, then runs this.
//   node scripts/first_load.mjs [folder of the built app]
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readGate } from '../gates/repo.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every script the page asks for by itself: those it names, and what they import at once. One that is imported later, by a tap, is not among them. */
export function firstLoad(dist) {
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const waiting = [...html.matchAll(/<(?:script|link)\b[^>]*>/g)].map(m => m[0]).filter(t => /^<script/.test(t) || /rel="modulepreload"/.test(t)).map(t => /(?:src|href)="([^"]+)"/.exec(t)?.[1]).filter(Boolean);
  const files = new Map();
  while (waiting.length) {
    const name = waiting.pop();
    if (files.has(name)) continue;
    const code = fs.readFileSync(path.join(dist, name));
    files.set(name, gzipSync(code).length);
    for (const m of code.toString().matchAll(/(?:\bimport|\bfrom)\s*"([^"]+\.js)"/g)) waiting.push(path.posix.join(path.posix.dirname(name), m[1]));
  }
  return { files: [...files.keys()], bytes: [...files.values()].reduce((a, b) => a + b, 0) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const limit = Number(process.env.GATE_JS_GZIP_MAX_KB ?? readGate(path.join(root, 'gates/phase-6.yaml')).thresholds.js_gzip_max_kb);
  const { files, bytes } = firstLoad(process.argv[2] ?? path.join(root, 'apps/web/dist')), kb = bytes / 1000;
  console.log(`The first page loads ${kb.toFixed(1)} KB of JavaScript in ${files.length} file(s); the limit is ${limit} KB.`);
  if (!files.length || !(kb < limit)) { console.error('FAILED: over the limit, or no script found.'); process.exit(1); }
}
