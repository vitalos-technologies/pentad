#!/usr/bin/env node
// Gate (APP-004, APP-010): the accessibility tests of the app, by name, in a real browser. A renamed or removed test fails here:
// a search that finds nothing would otherwise pass.
import { spawnSync } from 'node:child_process';
import { readGate } from '../gates/repo.mjs';

const screens = readGate(new URL('../gates/phase-6.yaml', import.meta.url)).thresholds.screens;
const { status, stdout } = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=^accessible: ', 'apps/web/test/app.browser.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
console.log(stdout);
const passed = (stdout.match(/^ok \d+ - accessible: (?!.*# SKIP)/gm) ?? []).length;
console.log(`${passed} of ${screens} screens passed`);
process.exit(status === 0 && passed === screens ? 0 : 1);
