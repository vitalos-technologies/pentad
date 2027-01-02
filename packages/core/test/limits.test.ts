// The limits the Owner can change (ADR-033, APP-289), as pure rules.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ENDS, LIMIT_NAMES, changeTo, endedBy, isOffered, limitsAt, raiseTerms, saidLimit, type ChangeRow, type Met, type Standing } from '../src/limits.ts';

const FILE = { max_position: 1000, daily_loss: 200, ai_budget: 6_000_000 }, MADE = '2027-01-05T10:00:00.000Z', COUNTS = '2027-01-06T21:15:00.000Z', NOW = '2027-01-05T12:00:00.000Z';
let n = 0;
const row = (over: Partial<ChangeRow>): ChangeRow => { const at = over.at ?? MADE, r: ChangeRow = { name: 'max_position', id: `r${++n}`, kind: 'raise', from: 1000, to: 1200, at, countsFrom: COUNTS, ...over }; return r.kind === 'raise' ? r : { ...r, countsFrom: over.countsFrom ?? at }; };
const position = (rows: ChangeRow[], at: string, met: Met[] = []): Standing | null => limitsAt(FILE, rows, met, at).max_position;
const value = (...a: Parameters<typeof position>): number | undefined => position(...a)?.value;

test('each goes as far as ADR-033 says, in its steps, and no further', () => {
  const adr = fs.readFileSync(new URL('../../../docs/adr/033-limits-the-owner-can-change.md', import.meta.url), 'utf8'), said = [...adr.matchAll(/^\| (Maximum position|Daily loss limit|AI budget) \| \$?([\d.]+)%?(?: a day)? \| \$?([\d.]+)%?(?: a day)? \| \$?([\d.]+)%? \|/gm)];
  assert.equal(said.length, 3);
  for (const [, label, from, to, step] of said) {
    const name = LIMIT_NAMES.find(n => ENDS[n].label === label)!, unit = name === 'ai_budget' ? 1_000_000 : 100;
    assert.deepEqual([ENDS[name].from, ENDS[name].to, ENDS[name].step], [from, to, step].map(v => Math.round(Number(v) * unit)), label);
    const { from: low, to: high, step: by } = ENDS[name];
    assert.deepEqual([low, high, low + by, low - by, high + by, low + 1, low + by / 2, Number.NaN, Infinity].map(v => isOffered(name, v)), [true, true, true, false, false, false, false, false, false]);
  }
  assert.deepEqual([saidLimit('max_position', 1000), saidLimit('daily_loss', 250), saidLimit('ai_budget', 6_000_000)], ['10%', '2.5%', '$6']);
});

test('limitsAt: no row is the file, a lower one counts at once, a raise to the millisecond from its time', () => {
  assert.deepEqual(limitsAt(FILE, [], [], NOW), Object.fromEntries(LIMIT_NAMES.map(name => [name, { value: FILE[name], waits: null, open: null }])));
  const down = [row({ kind: 'lower', to: 800 })], up = [row({ id: 'r' })];
  assert.deepEqual(['2027-01-05T09:59:59.999Z', MADE, NOW].map(at => value(down, at)), [1000, 800, 800]);
  assert.deepEqual(position(up, NOW), { value: 1000, waits: { value: 1200, countsFrom: COUNTS, at: MADE }, open: { id: 'r', value: 1200, why: null } });
  assert.deepEqual(['2027-01-06T21:14:59.000Z', COUNTS, '2027-01-06T21:15:01.000Z'].map(at => value(up, at)), [1000, 1200, 1200]);
  assert.deepEqual(position(up, COUNTS), { value: 1200, waits: null, open: null });
  // Each limit by itself.
  assert.deepEqual(Object.values(limitsAt(FILE, [...down, row({ name: 'ai_budget', kind: 'lower', from: 6_000_000, to: 1_000_000 })], [], NOW)).map(s => s?.value), [800, 200, 1_000_000]);
});

test('limitsAt: a raise that a stop or the loss limit met before it counted never counts, written down or not; one met afterwards stays', () => {
  const up = row({ id: 'r' }), met = (at: string, why: Met['why'] = 'stopped'): Met[] => [{ at, why }], LATER = '2027-01-08T12:00:00.000Z', AT = '2027-01-06T12:00:00.000Z';
  for (const why of ['stopped', 'loss_limit'] as const) assert.deepEqual(position([up], LATER, met(AT, why)), { value: 1000, waits: null, open: { id: 'r', value: 1200, why } }); // resumed since or not
  assert.deepEqual([MADE, '2027-01-06T21:14:59.999Z', COUNTS, LATER, '2027-01-05T09:59:59.999Z'].map(at => value([up], LATER, met(at))), [1000, 1000, 1200, 1200, 1200]);
  // The same whenever it is asked, and for the time before the stop as it was then.
  const written = [up, row({ kind: 'fell_away', from: 1200, to: 1000, at: '2027-01-07T09:00:00.000Z' })];
  for (const at of [AT, '2027-01-06T22:00:00.000Z', '2027-01-07T09:00:00.000Z', LATER]) assert.deepEqual([value([up], at, met(AT)), value(written, at, met(AT))], [1000, 1000], at);
  assert.equal(position(written, '2027-01-06T11:00:00.000Z', met(AT))?.waits?.value, 1200);
});

test('limitsAt: two changes on one day, a raise replaced, and a lowering after a raise that still waits', () => {
  const at = (h: number): string => `2027-01-05T${h}:00:00.000Z`, fall = (h: number, from: number, to = 1000): ChangeRow => row({ kind: 'fell_away', from, to, at: at(h) });
  assert.equal(value([row({ kind: 'lower', to: 900 }), row({ kind: 'lower', from: 900, to: 700, at: at(11) })], NOW), 700);
  const lowered = [row({}), fall(11, 1200), row({ kind: 'lower', to: 900, at: at(11) })];
  assert.deepEqual([value(lowered, NOW), value(lowered, '2027-01-09T12:00:00.000Z')], [900, 900]); // and the raise never comes back
  const replaced = [row({}), fall(11, 1200), row({ to: 1500, at: at(11) })];
  assert.deepEqual([position(replaced, NOW)?.waits?.value, value(replaced, COUNTS)], [1500, 1500]);
  assert.deepEqual(['2027-01-06T22:00:00.000Z', '2027-01-07T12:00:00.000Z'].map(t => value([row({}), row({ kind: 'lower', from: 1200, to: 1100, at: '2027-01-07T10:00:00.000Z' })], t)), [1200, 1100]);
});

test('limitsAt: rows that don\u2019t fit together give no value at all, and never the file\u2019s', () => {
  for (const [why, ...rows] of [
    ['a made-up beginning', row({ kind: 'lower', from: 2000, to: 1900 })], ['beyond the ends', row({ to: 2100 })], ['between the steps', row({ kind: 'lower', to: 850 })], ['a raise that lowers', row({ to: 900 })], ['a lowering that raises', row({ kind: 'lower', to: 1100 })],
    ['a time that is none', row({ at: 'soon' })], ['counted before it was made', row({ countsFrom: '2027-01-04T21:15:00.000Z' })], ['another kind', row({ kind: 'other' as 'lower', to: 900 })], ['an end of nothing', row({ kind: 'fell_away', from: 1200, to: 1000 })],
    ['a change while a raise waits', row({}), row({ kind: 'lower', to: 900, at: '2027-01-05T11:00:00.000Z' })], ['time that runs backwards', row({ kind: 'lower', to: 900 }), row({ kind: 'lower', from: 900, to: 800, at: '2027-01-05T09:00:00.000Z' })],
  ] as [string, ...ChangeRow[]][]) assert.equal(position(rows, NOW), null, why);
  assert.equal(limitsAt(FILE, [row({ to: 2100 })], [], NOW).daily_loss?.value, 200); // the others can be read
  assert.deepEqual(Object.values(limitsAt(FILE, [], [{ at: 'x', why: 'stopped' }], NOW)), [null, null, null]);
  assert.deepEqual(Object.values(limitsAt(FILE, [row({ name: 'stop_loss' as 'max_position' })], [], NOW)), [null, null, null]);
});

test('what a choice is: up needs the passkey, down and back do not, and the same again is nothing', () => {
  const still = position([], NOW)!, waits = position([row({})], NOW)!;
  assert.deepEqual([1100, 900, 1000].map(v => changeTo(still, v)), ['raise', 'lower', null]);
  assert.deepEqual([1300, 1100, 1200, 1000, 900].map(v => changeTo(waits, v)), ['raise', 'raise', null, 'take_back', 'lower']);
  assert.deepEqual((['raise', 'lower', 'take_back'] as const).map(c => endedBy(waits.open!, c)), ['replaced', 'lowered', 'taken_back']);
  assert.equal(endedBy({ id: 'r', value: 1200, why: 'loss_limit' }, 'lower'), 'loss_limit');
});

test('the passkey signs each raise with both of its values, in one order whatever the order asked', () => {
  const a = { name: 'ai_budget', from: 6_000_000, to: 7_000_000 } as const, p = { name: 'max_position', from: 1000, to: 1200 } as const;
  assert.equal(raiseTerms([a, p]), 'limits|max_position:1000:1200|ai_budget:6000000:7000000|');
  assert.equal(raiseTerms([p, a]), raiseTerms([a, p]));
});
