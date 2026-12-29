#!/usr/bin/env node
// Gate (FND-006, ADR-010): the app's own screens against the mockup, in demo mode, served by the Worker.
//   node scripts/gate_design.mjs 01 [15 ...]     the screens to check; at least one, so an empty check cannot pass
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serveApp } from './serve_app.mjs';

const screens = process.argv.slice(2).filter(a => /^\d\d$/.test(a));
if (!screens.length) { console.error('usage: gate_design.mjs <screen number> ...'); process.exit(2); }
const app = await serveApp();
const check = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'design_check.mjs'), '--base', app.base, ...screens], { stdio: 'inherit' });
const status = await new Promise(resolve => check.on('exit', resolve));
await app.close();
process.exit(status ?? 1);
