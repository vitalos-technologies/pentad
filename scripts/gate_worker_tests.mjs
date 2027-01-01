#!/usr/bin/env node
// Gate checks that are about code: the Worker tests that prove them are run (for the two about X and for Discover the app's too, for the
// rules those of packages/core), and every one named here must have run and passed. A test that was renamed, removed or skipped fails the
// gate; it never passes by being absent.
//   node scripts/gate_worker_tests.mjs point-in-time | provider-down | payload-guard | ai-budget | manager-sheet | x-off | source-wording |
//     discover | risk | eligibility | money-paths | order-call-sites | kill-switch | replay-no-lookahead | missed-run | image-proxy | alerts |
//     notification-dedupe | push-content | drill-kill-switch | intel-collect | rehearsal
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readGate } from '../gates/repo.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The twenty screens, from the design and not from the test: one that is left out of the test fails the gate. */
const SCREENS = fs.readdirSync(path.join(root, 'design/screens')).map(f => path.basename(f, '.md')).sort();
const AS_OF = ['barsAsOf', 'shareDaysAsOf', 'splitsAsOf', 'listedEventsAsOf', 'newsAsOf', 'filingsAsOf', 'factsAsOf', 'nextEarningsAsOf', 'recommendationsAsOf', 'coinFiguresAsOf'];
export const CHECKS = {
  'point-in-time': {
    files: ['test/point-in-time.test.ts', 'test/daily.test.ts', 'test/alpaca.test.ts'],
    must: [...AS_OF.map(r => `${r} never shows what came later`), 'every reader of provider data takes a moment and is tested above, or is on a list with its reason', 'the point in time comes after the last fetch, and nothing is fetched after it', 'no code outside storage/ selects from the provider tables'],
  },
  'provider-down': {
    files: ['test/daily.test.ts', 'test/providers.test.ts', 'test/agents/research.test.ts'],
    must: [...['alpaca', 'finnhub', 'sec', 'coingecko'].map(p => `${p} is down: the run goes on, says what is missing, and is degraded`), 'three calls in a row that fail: the rest of the step stops asking that provider, and only that one', 'the run says how many were researched, and is not whole when the model was down or the budget ran out', 'a split whose history cannot be fetched: nothing new is stored for that name, and the next evening puts it right'],
  },
  'payload-guard': {
    files: ['test/payload.test.ts', 'test/providers.test.ts'],
    must: ['8388608 bytes: stored whole and handed back', '8388609 bytes: stored whole, never handed back', 'an answer over 8 MB is kept and never parsed'],
  },
  alerts: {
    files: ['test/push.test.ts'],
    must: ['an alert fires when the price goes over its target, not for lying beyond it, and "once" is once', '"always" is at most once an hour, and "daily" once a London day', 'a share is looked at in US market hours only, on New York\u2019s clock, winter and summer',
      'no price, an old price or two looks at once never fire twice or by mistake, and a failed call is written down', 'an alert without a push is shown in the app only; one with is sent in the same minute'],
  },
  'notification-dedupe': {
    zero: 'GATE_DUPLICATES_MAX', replays: 'GATE_DUPLICATE_REPLAYS',
    files: ['test/phone-lines.test.ts', 'test/push.test.ts'],
    must: ['a notice is written in two places, each with the key of its event; what is sent is read from there, but for the last word to a removed device',
      'one event told again and again, as often as the gate asks, is one notice: a price alert, a reminder, and each way to write one', 'a notice goes once to every device there was when it came, with its title, its body, its place and nothing else'],
  },
  'push-content': {
    files: ['test/phone-lines.test.ts', 'test/push.test.ts'],
    must: ['a notice goes once to every device there was when it came, with its title, its body, its place and nothing else', 'no words of a notice are built from anything named after a balance, an account number, an address or a secret', 'the phone shows a message without a button'],
  },
  'image-proxy': {
    files: ['test/pictures.test.ts', 'test/notices.test.ts', 'test/providers.test.ts'],
    must: ['only the picture host of our news provider, by https and nothing beside it', 'the other side is asked without a cookie or a key of ours, and no redirect is followed', 'too large, broken, refused and what is no picture are all no picture',
      'the route gives a stored story\u2019s picture by the story\u2019s id, with our own headers and none of theirs', 'a picture is named by its story and only when it is on the news provider\u2019s own host', 'nothing but reading leaves for a data provider: Alpaca\'s key for prices could place paper orders too'],
  },
  // Ten minutes, on invented data, so what it says as it goes may be public.
  'intel-collect': {
    files: ['test/intel/run.test.ts', 'test/intel/gdelt.test.ts', 'test/intel/register.test.ts'],
    must: ['a source that fails is written down with the reason, tried again after a growing gap, and stops no other', 'from 20:45, and while an evening run is still at work, nothing is asked',
      'GDELT: what was missed is made up for, the oldest first and some at a time, and a file that is late is asked for again', "the SEC's day is shared: the engine stops at its own share, and leaves the evening and a new list of names what they need",
      'the 30 days before are read an hour at a time, the newest first, with the evening left out, and only once', 'INT-004: the engine writes only its own tables, and the evening run knows nothing of it',
      'a file as large as a real one is read whole in this runtime, and only what fits a name is left of it', 'what is stored of a file: articles, whom they are about, and one file with no headline in it (INT-011)', 'every source the engine asks is in the register, with what it may be used for and the day its terms were read'],
  },
  rehearsal: {
    files: ['test/rehearsal/ten-evenings.rehearsal.ts'], config: 'test/rehearsal/vitest.config.ts',
    must: ['the practice evenings propose what the manager chose, under the rules of today', 'two practice evenings, ten with the pretend broker and the days between them: nothing is as it should not be', 'each order became what it had to',
      'the gate of Phase 4 counts the ten evenings back to the one that did not publish', 'the Worker logged no error but that Alpaca did not answer, while it did not'],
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
  'replay-no-lookahead': {
    files: ['test/pipeline/replay.test.ts', 'test/replay-run.test.ts'],
    must: ['rows fetched after as_of change nothing, so a report can be made again', 'a coin\'s half day is not replayed as a whole one', 'taken up again after a break it reads what it was to read at the start, past midnight too',
      'restarted days later, before or after it knew what to replay: rows fetched since the start change nothing, not one figure', 'a session that is still going on is not replayed, although it has a price already'],
    core: {
      files: ['test/replay.test.ts'],
      must: ['the replay reads no future data (ENG-081)', 'of a coin\'s bar for the day, only the open is known that evening: its high, low and close change nothing (ENG-081)', 'the evening run knows a share\'s close for the day, and a coin\'s only to the day before', 'a coin\'s close for the day still running decides nothing that evening', 'nothing after the last evening run is counted'],
    },
  },
  'drill-kill-switch': {
    files: ['test/broker/passkeys.test.ts', 'test/broker/reconcile.test.ts', 'test/pipeline/publish.test.ts'],
    must: [
      'drill: the kill switch goes on, everything but the stop is cancelled and blocked, it goes off, and service is normal again',
      'RSK-021: Stop with half of its cancels lost: the rest go in the next round, until nothing but the stops is open', 'with the switch on, or unknown, calls are kept and nothing is proposed (ENG-073)',
    ],
  },
  'missed-run': {
    minutes: 'GATE_MISSED_RUN_ALERT_MINUTES',
    files: ['test/push.test.ts'],
    must: ['winter', 'summer'].flatMap(season => ['never starts', 'is refused'].map(what => `drill: the evening's run ${what}, in ${season}, and the phone rings in time`)),
  },
  'manager-sheet': {
    files: ['test/agents/manager.test.ts'],
    must: ['no raw provider text reaches the manager, although the research sheets held it', 'its code reads no table that holds provider text', 'the sheet: held first, then by score, with every number worked out by code', 'on live data nothing worked out from Alpaca prices is sent: the manager is not asked while Alpaca is not confirmed', 'on live data the manager is asked, now that Alpaca is confirmed'],
  },
  'ai-budget': {
    files: ['test/agents/model.test.ts', 'test/agents/research.test.ts'],
    must: ['the call that would cross the cap is not made; the one that just fits is', 'two steps at once cannot pass the cap together, and what is kept for the manager holds for both', 'no price, no cap or too long a prompt is an error, never a free call', 'when the budget is used up nothing is called: a recent verdict is carried forward, an old one is not'],
  },
  risk: {
    core: {
      files: ['test/risk.test.ts', 'test/prechecks.test.ts'], atLeast: 'GATE_RISK_CASES_MIN',
      must: ['risk gate: exactly 10%: passes', 'risk gate: one cent over 10%: position_limit', 'an unknown portfolio value fails both checks that need it', 'nothing at all is blocked five times, without throwing', 'a missing or impossible limit blocks', 'whatever passes is inside every limit, over many mixed inputs', 'nothing at all is refused, without throwing'],
    },
  },
  eligibility: {
    core: { files: ['test/candidates.test.ts'], must: ['every combination of the three signals (ENG-040, ENG-043)', 'each other condition on its own', 'chase guard: more than the limit over five sessions, exactly (ENG-042)'] },
  },
  'money-paths': {
    // The tests prove that there is never a second order. A gate that allowed one would ask for something else than they show.
    zero: 'GATE_DUPLICATE_ORDERS_MAX',
    files: ['test/broker/decide.test.ts', 'test/broker/watch.test.ts', 'test/broker/routes.test.ts', 'test/broker/passkeys.test.ts', 'test/broker/stops.test.ts'],
    must: [
      'two taps at once, twice over: one order', 'a second confirm while the first is still talking to the broker gets the first one\'s order, and sends nothing',
      'two taps at once and a later repeat, with one key or with new ones: one order, and each answer names it', 'BRK-012: the send is lost, late or answered with silence; no road leads to a second order',
      'silence on the send and on the look-up: not known, and left alone for a minute before it may go again', 'the broker says no: closed, and never sent again',
      'BRK-022: cancelled only when the broker says so; too late when it had filled', 'a cancel the broker did not get is asked again, and one for an order that turns up late still works', 'an order the Owner cancelled while nobody could say where it was is never sent again',
      'one proof twice at the same moment is one order; one that a failed check used up is spent', 'the broker never got it: a repeat without a proof sends nothing, and a new proof sends it once',
      'the keeper and a sale at the same moment: one of them gives way, and nothing is sold twice', 'TST-005: whatever the Owner taps, the broker does and the clock says, no proposal makes two orders or costs more than it said',
    ],
  },
  'order-call-sites': {
    files: ['test/broker/decide.test.ts', 'test/broker/passkeys.test.ts', 'test/views.test.ts'],
    must: [
      'SEC-005: an order leaves from one place, and only confirm leads there', 'the door opens only to an order that was cleared on its own terms', 'confirm needs the approval, and the figures that were on the screen',
      'each check made wrong by itself: nothing is sent, and no order is written', 'RSK-003: past the code: a yes to an order takes a used proof for that very proposal, in the same write', 'RSK-002: past the code: an order on any other terms than its proposal\'s is refused',
    ],
  },
  'kill-switch': {
    files: ['test/broker/reconcile.test.ts', 'test/broker/decide.test.ts', 'test/broker/stops.test.ts', 'test/broker/passkeys.test.ts', 'test/api.test.ts'],
    must: [
      'RSK-020, RSK-021: the switch cancels every open order but the stops, expires what waits, and blocks', 'RSK-021: Stop with half of its cancels lost: the rest go in the next round, until nothing but the stops is open', 'RSK-021: the switch does not cancel a stop, not even for a moment',
      'the Owner\'s stop is written before anything else, and stands when everything after it fails', 'with a setting wrong the kill switch still turns on; turning it off, and every buy, waits',
      'the switch goes on while the checks run: nothing is sent', 'the switch goes on after the decision is written: the order is not sent', 'the switch cannot be read right before the send: that counts as on, and nothing leaves',
      'RSK-022: two orders in a row turned down, and a buy that cost too much, each stop trading; after "off" they start from nothing', 'Resume: only with a proof for the stop that is in force',
    ],
  },
};

/** What is wrong with a test run, given Vitest's JSON report, or `fromTap`'s. */
export function problemsIn(report, must) {
  const tests = (report.testResults ?? []).flatMap(f => f.assertionResults ?? []);
  const problems = tests.filter(t => t.status === 'failed').map(t => `failed: ${t.title}`);
  for (const title of must) if (!tests.some(t => t.title === title && t.status === 'passed')) problems.push(`did not run and pass: ${title}`);
  if (!report.success && !problems.length) problems.push('the test run did not finish well');
  return [...new Set(problems)];
}

/** The report of Node's own test runner (TAP), in the same shape. A test that was skipped or is still to do has not passed. */
export function fromTap(text, success) {
  const tests = [...text.matchAll(/^(not )?ok \d+ - (.*)$/gm)].map(([, not, rest]) => {
    const [, title, instead] = /^(.*?)(?: # (SKIP|TODO).*)?$/.exec(rest);
    return { title: title.replaceAll('\\#', '#').replaceAll('\\\\', '\\'), status: not ? 'failed' : instead ? 'skipped' : 'passed' };
  });
  return { success, testResults: [{ assertionResults: tests }] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const name = process.argv[2], check = CHECKS[name];
  if (!check) { console.error(`usage: gate_worker_tests.mjs ${Object.keys(CHECKS).join(' | ')}`); process.exit(2); }
  const problems = [];
  const LIMITS = { GATE_RISK_CASES_MIN: process.env.GATE_RISK_CASES_MIN, GATE_DUPLICATE_ORDERS_MAX: process.env.GATE_DUPLICATE_ORDERS_MAX, GATE_MISSED_RUN_ALERT_MINUTES: process.env.GATE_MISSED_RUN_ALERT_MINUTES,
    GATE_DUPLICATES_MAX: process.env.GATE_DUPLICATES_MAX, GATE_DUPLICATE_REPLAYS: process.env.GATE_DUPLICATE_REPLAYS };
  if (name === 'payload-guard') {
    const { MAX_PARSED_BYTES } = await import(pathToFileURL(path.join(root, 'services/worker/src/storage/payload.ts')).href);
    const limit = Number(process.env.GATE_PAYLOAD_MAX_MB);
    if (!(MAX_PARSED_BYTES <= limit * 1024 * 1024)) problems.push(`the guard is ${MAX_PARSED_BYTES} bytes, the gate allows ${process.env.GATE_PAYLOAD_MAX_MB ?? 'nothing: run it through make gate'} MB`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')), file = path.join(dir, 'report.json');
  const run = (folder, { files, must, config }) => {
    // To a file: the runtime writes lines of its own beside the report.
    fs.rmSync(file, { force: true });
    spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, ...(config ? ['--config', config, '--disable-console-intercept'] : []), '--reporter=json', `--outputFile=${file}`], { cwd: path.join(root, folder), stdio: ['ignore', config ? 'inherit' : 'ignore', 'inherit'] });
    let report = {};
    try { report = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { problems.push(`the tests in ${folder} gave no report`); }
    problems.push(...problemsIn(report, must));
  };
  if (check.zero && LIMITS[check.zero] !== '0') problems.push(`${check.zero} is ${LIMITS[check.zero] ?? 'not set: run it through make gate'}, and these tests prove none at all`);
  if (check.minutes) {
    // The drill runs inside Cloudflare's runtime, where no setting of ours arrives, so it reads the gate's file itself.
    const { missed_run_alert_minutes: read } = readGate(path.join(root, 'gates/phase-8.yaml')).thresholds;
    if (LIMITS[check.minutes] !== String(read)) problems.push(`${check.minutes} is ${LIMITS[check.minutes] ?? 'not set: run it through make gate'}, and the drill allows ${read} minutes`);
  }
  if (check.replays) {
    const { duplicate_replays: read } = readGate(path.join(root, 'gates/phase-7.yaml')).thresholds;
    if (LIMITS[check.replays] !== String(read)) problems.push(`${check.replays} is ${LIMITS[check.replays] ?? 'not set: run it through make gate'}, and the test replays ${read} times`);
  }
  if (check.files) run('services/worker', check);
  if (check.core) {
    const { files, must, atLeast } = check.core, { stdout, status } = spawnSync('node', ['--test', '--test-reporter=tap', ...files], { cwd: path.join(root, 'packages/core'), env: { ...process.env, NODE_TEST_CONTEXT: undefined }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
    const report = fromTap(stdout ?? '', status === 0), passed = report.testResults[0].assertionResults.filter(t => t.status === 'passed').length;
    problems.push(...problemsIn(report, must));
    if (atLeast && !(passed >= Number(LIMITS[atLeast]))) problems.push(`${passed} cases passed, and ${atLeast} is ${LIMITS[atLeast] ?? 'not set: run it through make gate'}`);
  }
  if (check.app) run('apps/web', check.app);
  fs.rmSync(dir, { recursive: true });
  if (problems.length) { for (const p of problems) console.error(p); process.exit(1); }
  console.log(`${name}: ${[check, check.app, check.core].reduce((n, c) => n + (c?.must?.length ?? 0), 0)} named tests ran and passed`);
}
