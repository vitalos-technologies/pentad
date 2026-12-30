#!/usr/bin/env node
// Gates of Phases 6 and 11 that are tests of the app in a real browser, by name: one test for each screen. A test that was renamed,
// removed or skipped fails here: a search that finds nothing would otherwise pass. Phase 6 counts its 20 screens; Phase 11 says itself how
// many came later (ADR-026), and their tests have a file of their own, so that neither phase counts the other's.
//   node scripts/gate_app_tests.mjs a11y | navigation | dead-ui
import { spawnSync } from 'node:child_process';
import { readGate } from '../gates/repo.mjs';

/** How the names of a gate's tests begin. */
const TESTS = { a11y: 'accessible', navigation: 'taps', 'dead-ui': 'no dead control' };
const begins = TESTS[process.argv[2]];
if (!begins) { console.error(`usage: gate_app_tests.mjs ${Object.keys(TESTS).join(' | ')}`); process.exit(2); }
const later = process.env.GATE_NEW_SCREENS;
const screens = later === undefined ? readGate(new URL('../gates/phase-6.yaml', import.meta.url)).thresholds.screens : Number(later);
const file = later === undefined ? 'apps/web/test/app.browser.mjs' : 'apps/web/test/new-screens.browser.mjs';
const { status, stdout } = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=^${begins}: `, file], { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
console.log(stdout);
const passed = (stdout.match(new RegExp(`^ok \\d+ - ${begins}: (?!.*# SKIP)`, 'gm')) ?? []).length;
console.log(`${passed} of ${screens} screens passed`);
process.exit(status === 0 && passed === screens ? 0 : 1);
