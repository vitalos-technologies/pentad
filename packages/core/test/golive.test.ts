import assert from 'node:assert/strict';
import { test } from 'node:test';
import limits from '../../../config/go-live.json' with { type: 'json' };
import { afterCosts, goLiveConditions, type GoLiveInput } from '../src/golive.ts';

const day = (k: number): string => new Date(Date.parse('2027-01-04') + k * 86_400_000).toISOString().slice(0, 10);
const point = (k: number, valueCents: bigint, benchmarkCents: bigint | null = 100_000n, costCents = 0n, rawCents = valueCents): GoLiveInput['points'][number] => ({ date: day(k), valueCents, rawCents, benchmarkCents, costCents });
/** A trial that meets all eight, each of the figures at its limit where it can be. */
const GOOD: GoLiveInput = {
  points: [point(0, 100_000n), point(20, 90_000n, 92_000n), point(56, 100_000n)], calls: { final: 60, right: 30 }, discipline: { outsideGate: 0, duplicates: 0, unexplained: 0 },
  days: Array.from({ length: 40 }, (_, k) => k !== 5 && k !== 9), spend: { ai: { highestMicroUsd: 1_000_000, capMicroUsd: 1_000_000 }, calls: [{ provider: 'alpaca', highestDay: 5000, limit: 5000 }], paidSources: 0 },
};
const met = (over: Partial<GoLiveInput>): number[] => goLiveConditions({ ...GOOD, ...over }, limits).filter(c => c.met).map(c => c.n);
const but = (n: number): number[] => [1, 2, 3, 4, 5, 6, 7, 8].filter(k => k !== n);

test('all eight at their limits are met, and the report can say each', () => {
  const all = goLiveConditions(GOOD, limits);
  assert.deepEqual(all.map(c => [c.n, c.measured, c.met]), [1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, true, true]));
  assert.deepEqual(all.map(c => c.value), ['8 full weeks (56 days)', '60', '+0.00 points', '-10.00%, buy and hold -8.00%', '50.0% (30 of 60)', '0 outside the gate, 0 duplicate, 0 unexplained', '95.0% (38 of 40)', 'AI $1.00 on the highest day; alpaca 5000 of 5000 calls; 0 paid data sources, as read from the configuration']);
});

test('one step past each limit, and that condition alone is not met', () => {
  const three = (value: bigint, theirs: bigint, last = 100_000n, cost = 0n): GoLiveInput['points'] => [point(0, 100_000n), point(20, value, theirs), point(56, last, 100_000n, cost)];
  const cases: [number, Partial<GoLiveInput>][] = [
    [1, { points: [point(0, 100_000n), point(55, 100_000n)] }], [1, { points: [point(0, 100_000n), point(85, 100_000n)] }], [2, { calls: { final: 59, right: 40 } }],
    [3, { points: three(90_000n, 92_000n, 99_999n) }], [3, { points: three(90_000n, 92_000n, 100_000n, 1n) }],
    [4, { points: three(89_999n, 92_000n) }], [4, { points: three(90_000n, 92_001n) }],
    [5, { calls: { final: 61, right: 30 } }], [6, { discipline: { ...GOOD.discipline, outsideGate: 1 } }], [6, { discipline: { ...GOOD.discipline, duplicates: 1 } }], [6, { discipline: { ...GOOD.discipline, unexplained: 1 } }],
    [7, { days: GOOD.days.slice(0, 39) }], [7, { days: Array.from({ length: 400 }, (_, k) => k !== 5 && k !== 6) }],
    [8, { spend: { ...GOOD.spend, ai: { highestMicroUsd: 1_000_001, capMicroUsd: 1_000_000 } } }], [8, { spend: { ...GOOD.spend, calls: [{ provider: 'sec', highestDay: 5001, limit: 5000 }] } }], [8, { spend: { ...GOOD.spend, paidSources: 1 } }],
  ];
  for (const [n, over] of cases) assert.deepEqual(met(over), but(n), JSON.stringify(over, (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v)));
  assert.deepEqual(met({ points: [point(0, 100_000n), point(84, 100_000n)] }), [1, 2, 3, 4, 5, 6, 7, 8]); // the last day of the twelfth week
});

test('a fall that only rounds to 10% is over the limit', () => {
  const [, , , drawdown] = goLiveConditions({ ...GOOD, points: [point(0, 10_000_000n, 10_000_000n), point(20, 8_999_999n, 9_000_000n), point(56, 10_000_000n, 10_000_000n)] }, limits);
  assert.deepEqual([drawdown!.met, drawdown!.value], [false, '-10.00%, buy and hold -10.00%']);
});

test('what is not there is not measured, and never met', () => {
  const none = goLiveConditions({ points: [], calls: { final: 0, right: 0 }, discipline: GOOD.discipline, days: [], spend: GOOD.spend }, limits);
  assert.deepEqual(none.map(c => c.measured), [false, true, false, false, false, true, false, true]);
  assert.ok(none.every(c => c.measured || (!c.met && c.value === 'not measured yet')));
  assert.deepEqual(met({ points: [point(0, 100_000n, null), point(56, 200_000n, null)] }), [1, 2, 5, 6, 7, 8]); // no basket yet
  assert.deepEqual(met({ points: [point(0, 0n), point(56, 100_000n)] }).includes(3), false);
  // A start from nothing, on either side: no return can be told from it, and nothing is divided by it.
  assert.deepEqual(met({ points: [point(0, 100_000n, 0n), point(56, 200_000n, 0n)] }).includes(3), false);
  for (const [line, account] of [[0n, 5n], [5n, 0n]] as const) assert.equal(afterCosts([point(0, line, 1n, 0n, account), point(1, 5n)]), null);
});

test('costs come off each day\'s return, as a part of what the account was worth, whatever was paid in', () => {
  // $1,000 bought for $400 at 5 bps is $0.20, 2 bps of the account. Then +10%.
  const cheap = afterCosts([point(0, 100_000n), point(1, 100_000n, 100_000n, 20n), point(2, 110_000n)])!;
  assert.equal((cheap.over * 1_000_000n) / cheap.under, 1_099_780n); // 0.9998 x 1.1
  // The account is worth ten times the line, because money was paid in: the same $0.20 is a tenth of that.
  const paid = afterCosts([point(0, 100_000n, 100_000n, 0n, 1_000_000n), point(1, 100_000n, 100_000n, 20n, 1_000_000n)])!;
  assert.equal((paid.over * 1_000_000n) / paid.under, 999_980n);
});
