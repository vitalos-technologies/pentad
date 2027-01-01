import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { NO_DATABASE, NoWayIn, answer, endsSoon, missedTwice, needs, redForAnHour, reportFrom, silence, tellWell, verdictOf, wholeDatabase } from '../needs_you.mjs';

const NOW = Date.parse('2027-01-11T09:00:00Z'), ago = hours => new Date(NOW - hours * 3_600_000).toISOString();
const evening = (date, status = 'complete') => ({ date, began: `${date}T21:15:03.000Z`, ended: status === 'running' ? null : `${date}T21:50:00.000Z`, status });
const well = { problems: [], watched_at: ago(0.05), signals: { run: { state: 'ok', since: ago(500) } }, evenings: [evening('2027-01-10'), evening('2027-01-09'), evening('2027-01-08')] };
const but = over => needs({ ...well, ...over }, NOW), signal = (name, state, hours) => but({ signals: { [name]: { state, since: ago(hours) } } });

test('an app that is well needs nobody, and so does one on sample data that has watched nothing yet but its own mark', () => {
  assert.deepEqual(needs(well, NOW), []);
  assert.deepEqual(but({ signals: {}, evenings: [] }), []);
});

test('an app that says nothing, has a setting wrong or does not watch itself needs the Owner', () => {
  const body = { ...well, secrets: { A: true } }, ends = { expires_on: ago(-24) };
  assert.deepEqual([verdictOf(null, null, NOW), verdictOf({}, null, NOW), verdictOf(body, null, NOW)], [{ silent: true, owner: false }, { silent: true, owner: false }, { silent: false, owner: false }]);
  // The Worker runs and its database does not: a report of a dead app, by the very words the Worker has for it.
  assert.deepEqual(verdictOf({ ...body, problems: [NO_DATABASE], watched_at: null, evenings: [] }, null, NOW), { silent: true, owner: false });
  assert.ok(fs.readFileSync(new URL('../../services/worker/src/routes/health.ts', import.meta.url), 'utf8').includes(`problems.push('${NO_DATABASE}')`));
  assert.deepEqual([silence(body), silence({ ...body, problems: ['x'] }), silence(null)], [[], [], [NO_DATABASE]]);
  assert.deepEqual([verdictOf({ ...body, problems: ['x'] }, null, NOW), verdictOf(null, ends, NOW)], [{ silent: false, owner: true }, { silent: true, owner: true }]);
  assert.deepEqual(but({ problems: ['secret X is missing'] }), ['problems']);
  assert.deepEqual([but({ watched_at: ago(0.9) }), but({ watched_at: ago(1.1) }), but({ watched_at: null })], [[], ['watchdog'], ['watchdog']]);
});

test('the run: one evening missed is only told by the app, two in a row need the Owner, however they were missed', () => {
  const [last, before, first] = well.evenings;
  assert.deepEqual(but({ evenings: [evening(last.date, 'failed'), before, first] }), []);
  assert.deepEqual(but({ evenings: [evening(last.date, 'degraded'), evening(before.date, 'failed'), first] }), []);
  for (const evenings of [[evening(last.date, 'failed'), evening(before.date, 'failed'), first], [evening(before.date, 'failed'), first], [first], [evening(last.date, 'running'), evening(before.date, 'running'), first]]) assert.deepEqual(but({ evenings }), ['run']);
  // The very first evening went wrong: nothing came before it.
  assert.deepEqual(but({ evenings: [evening(last.date, 'failed')] }), []);
  // At 21:30 tonight's run is not over yet, so the two before it count; at 22:15 it is missed.
  assert.deepEqual([missedTwice([evening('2027-01-10', 'failed'), evening('2027-01-09')], Date.parse('2027-01-11T21:30:00Z')), missedTwice([evening('2027-01-10', 'failed'), evening('2027-01-09')], Date.parse('2027-01-11T22:15:00Z'))], [false, true]);
});

test('reconciliation and the backups at once; a provider and the budget only when it goes on past the next evening', () => {
  for (const name of ['reconciliation', 'backups']) assert.deepEqual([signal(name, 'bad', 0), signal(name, 'ok', 90), signal(name, 'unknown', 90)], [[name], [], []]);
  for (const name of ['providers', 'spend']) assert.deepEqual([signal(name, 'bad', 24), signal(name, 'bad', 25), signal(name, 'ok', 90)], [[], [name], []]);
  // These stop trading by themselves and are told by push at once.
  for (const name of ['stops', 'journal', 'orders', 'round', 'quality']) assert.deepEqual(signal(name, 'bad', 90), []);
});

test('the deploy token: thirty days before it ends', () => {
  const at = days => ({ expires_on: new Date(NOW + days * 86_400_000).toISOString() });
  assert.deepEqual([at(31), at(29), at(-1), {}, null].map(t => endsSoon(t, NOW)), [false, true, true, false, false]);
});

test('a look that cannot be made needs the Owner the third time in a row, and not the first or the second', async () => {
  const refused = async () => { throw new Error('Cloudflare said something private'); }, runs = (...c) => async () => c.map(conclusion => ({ conclusion }));
  const after = async (...c) => (await answer(refused, runs(...c))).owner;
  assert.deepEqual([await after(), await after('failure'), await after('failure', 'success', 'failure'), await after('success', 'failure', 'failure')], [false, false, false, false]);
  assert.deepEqual([await after('failure', 'failure'), await after('failure', 'cancelled', 'failure', 'success')], [true, true]);
  // The run stays red, or it would not count the next time; and the reason is not said.
  const { failed, said } = await answer(refused, runs('failure', 'failure'));
  assert.equal(failed, true);
  assert.doesNotMatch(said.join(), /private/);
  assert.deepEqual(await answer(async () => ({ owner: true, silent: false, said: ['x'] }), refused), { owner: true, silent: false, shut: false, said: ['x'], failed: false });
});

test('a moment without the database, or without an answer, is asked about again and is no silence', async () => {
  const report = problems => ({ status: 200, by: 'the Worker', body: { ...well, secrets: { A: true }, problems } }), gone = report([NO_DATABASE]), none = { status: 'nothing', by: 'nobody' };
  const last = async (...answers) => { let n = 0; const body = await reportFrom(async () => answers[Math.min(n++, answers.length - 1)], async () => undefined); return [verdictOf(body, null, NOW).silent, n]; };
  assert.deepEqual([await last(report([])), await last(gone, report([])), await last(none, gone, report([])), await last(gone), await last(none)], [[false, 1], [false, 2], [false, 3], [true, 36], [true, 36]]);
  await assert.rejects(last({ status: 403, by: "Cloudflare's sign-in" }), NoWayIn);
});

test('a check that cannot get in is told when it has been so for an hour, in an issue of its own (pentad-02)', async () => {
  const at = (conclusion, minutes) => ({ conclusion, created_at: new Date(NOW - minutes * 60_000).toISOString() });
  const told = async (...runs) => { const { owner, silent, shut, failed } = await answer(async () => { throw new NoWayIn('no way in'); }, async () => runs, NOW); assert.deepEqual([owner, silent, failed], [false, false, true]); return shut; };
  // The first, one that ran twice within minutes, and a good look in between: not yet.
  for (const runs of [[], [at('failure', 7)], [at('failure', 44), at('success', 60)], [at('success', 60), at('failure', 120)], [at('failure', 7), at('success', 50), at('failure', 120)]]) assert.equal(await told(...runs), false);
  for (const runs of [[at('failure', 60)], [at('failure', 45), at('success', 120)], [at('failure', 7), at('cancelled', 30), at('failure', 60), at('success', 120)], [at('failure', 60), at('failure', 120)]]) assert.equal(await told(...runs), true);
  assert.equal(redForAnHour([at('cancelled', 60)], NOW), false);
});

test('the database is held against the migrations of the commit that is live; one that is missing, or a list that cannot be had, makes the look red', async () => {
  const asked = [], files = (...names) => async p => { asked.push(p); return names.map(name => ({ name })); }, body = { build: 'abc', migration: '0027_b.sql', migrations: ['0018_a.sql', '0027_b.sql'] };
  await wholeDatabase(body, files('README.md', '0027_b.sql', '0018_a.sql'));
  assert.deepEqual(asked, ['packages/db/migrations?ref=abc']);
  await assert.rejects(wholeDatabase(body, files('0018_a.sql', '0020_c.sql', '0027_b.sql')), /^Error: production's database is without 0020_c\.sql$/);
  await assert.rejects(wholeDatabase(body, files()), /is without its migrations/);
  await assert.rejects(wholeDatabase(body, async () => { throw new Error('GitHub answered 404'); }), /404/);
});
test('production is told that the look was made, with POST, and anything but its short yes is red', async () => {
  const asked = [], says = status => async method => { asked.push(method); if (status === null) throw new Error('secret words'); return { status }; };
  await tellWell(says(204));
  for (const status of [200, 401, 403, 500, null]) await assert.rejects(tellWell(says(status)), e => /did not take the word/.test(e.message) && !/secret words/.test(e.message));
  assert.deepEqual(new Set(asked), new Set(['POST']));
});
