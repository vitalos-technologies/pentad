#!/usr/bin/env node
// Gate checks that are about code: the Worker tests that prove them are run (for the two about X and for Discover the app's too), and every one named here must have
// run and passed. A test that was renamed, removed or skipped fails the gate; it never passes by being absent.
//   node scripts/gate_worker_tests.mjs point-in-time | provider-down | payload-guard | ai-budget | manager-sheet | x-off | source-wording | discover
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The twenty screens, from the design and not from the test: one that is left out of the test fails the gate. */
const SCREENS = fs.readdirSync(path.join(root, 'design/screens')).map(f => path.basename(f, '.md')).sort();
const AS_OF = ['barsAsOf', 'shareDaysAsOf', 'splitsAsOf', 'listedEventsAsOf', 'newsAsOf', 'filingsAsOf', 'factsAsOf', 'nextEarningsAsOf', 'recommendationsAsOf', 'coinFiguresAsOf'];
export const CHECKS = {
  'point-in-time': {
    files: ['test/point-in-time.test.ts', 'test/daily.test.ts', 'test/alpaca.test.ts'],
    must: [...AS_OF.map(r => `${r} never shows what came later`), 'every reader that takes a moment is in the list above', 'the point in time comes after the last fetch, and nothing is fetched after it', 'no code outside storage/ selects from the provider tables'],
  },
  'provider-down': {
    files: ['test/daily.test.ts', 'test/providers.test.ts'],
    must: [...['alpaca', 'finnhub', 'sec', 'coingecko'].map(p => `${p} is down: the run goes on, says what is missing, and is degraded`), 'three calls in a row that fail: the rest of the step stops asking that provider, and only that one', 'a split whose history cannot be fetched: nothing new is stored for that name, and the next evening puts it right'],
  },
  'payload-guard': {
    files: ['test/payload.test.ts', 'test/providers.test.ts'],
    must: ['8388608 bytes: stored whole and handed back', '8388609 bytes: stored whole, never handed back', 'an answer over 8 MB is kept and never parsed'],
  },
  'x-off': {
    files: ['test/agents/x-off.test.ts'],
    must: ['X is switched off, with no money for it', 'no request can go to X: no address of it is in the code', 'no key of X is asked for or read', 'no agent is told of X, and a verdict speaks of the news'],
    app: {
      files: ['test/x-off.test.tsx'],
      must: [...SCREENS.map(id => `${id} names X nowhere, in any of its states`), 'the three sentences that follow the source'],
    },
  },
  'source-wording': {
    files: ['test/agents/x-off.test.ts', 'test/screens.test.ts'],
    must: ['X is switched off, with no money for it', 'no agent is told of X, and a verdict speaks of the news', 'Agents says which sources are in use from the settings, with the budget that goes with them'],
    app: {
      files: ['test/x-off.test.tsx'],
      must: ['the three sentences that follow the source', 'with X on the three read as in the mockup'],
    },
  },
  discover: {
    files: ['test/discover.test.ts'],
    must: ['nothing stored is no data, never an empty screen', 'each period runs from the close it starts at', 'the largest moves come first, falls too, and a name with a day missing is not among them', 'every share of a sector weighs the same, whatever its price; coins and names without a sector are left out', 'the route gives the screen its shape with live data, and says so while there is none'],
    app: { files: ['test/markets.test.tsx'], must: ['Discover: movers, groups, search, filters and the period'] },
  },
  'manager-sheet': {
    files: ['test/agents/manager.test.ts'],
    must: ['no raw provider text reaches the manager, although the research sheets held it', 'its code reads no table that holds provider text', 'the sheet: held first, then by score, with every number worked out by code', 'on live data nothing worked out from Alpaca prices is sent: the manager is not asked while Alpaca is not confirmed'],
  },
  'ai-budget': {
    files: ['test/agents/model.test.ts', 'test/agents/research.test.ts'],
    must: ['the call that would cross the cap is not made; the one that just fits is', 'two steps at once cannot pass the cap together, and what is kept for the manager holds for both', 'no price, no cap or too long a prompt is an error, never a free call', 'when the budget is used up nothing is called: a recent verdict is carried forward, an old one is not'],
  },
};

/** What is wrong with a test run, given Vitest's JSON report. */
export function problemsIn(report, must) {
  const tests = (report.testResults ?? []).flatMap(f => f.assertionResults ?? []);
  const problems = tests.filter(t => t.status === 'failed').map(t => `failed: ${t.title}`);
  for (const title of must) if (!tests.some(t => t.title === title && t.status === 'passed')) problems.push(`did not run and pass: ${title}`);
  if (!report.success && !problems.length) problems.push('the test run did not finish well');
  return [...new Set(problems)];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const name = process.argv[2], check = CHECKS[name];
  if (!check) { console.error(`usage: gate_worker_tests.mjs ${Object.keys(CHECKS).join(' | ')}`); process.exit(2); }
  const problems = [];
  if (name === 'payload-guard') {
    const { MAX_PARSED_BYTES } = await import(pathToFileURL(path.join(root, 'services/worker/src/storage/payload.ts')).href);
    const limit = Number(process.env.GATE_PAYLOAD_MAX_MB);
    if (!(MAX_PARSED_BYTES <= limit * 1024 * 1024)) problems.push(`the guard is ${MAX_PARSED_BYTES} bytes, the gate allows ${process.env.GATE_PAYLOAD_MAX_MB ?? 'nothing: run it through make gate'} MB`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')), file = path.join(dir, 'report.json');
  const run = (folder, { files, must }) => {
    // To a file: the runtime writes lines of its own beside the report.
    fs.rmSync(file, { force: true });
    spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${file}`], { cwd: path.join(root, folder), stdio: ['ignore', 'ignore', 'inherit'] });
    let report = {};
    try { report = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { problems.push(`the tests in ${folder} gave no report`); }
    problems.push(...problemsIn(report, must));
  };
  run('services/worker', check);
  if (check.app) run('apps/web', check.app);
  fs.rmSync(dir, { recursive: true });
  if (problems.length) { for (const p of problems) console.error(p); process.exit(1); }
  console.log(`${name}: ${check.must.length + (check.app?.must.length ?? 0)} named tests ran and passed`);
}
