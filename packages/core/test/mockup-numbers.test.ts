// TST-004: the numbers in the Owner's mockup are tests. If a rule changes and one of these fails, either the rule is
// wrong or the mockup's sample data no longer describes the product; decide which before touching the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planBuy, stopPrice } from '../src/sizing.ts';
import { reviewRisk, blockText } from '../src/risk.ts';
import { grade } from '../src/grading.ts';
import { technicals } from '../src/technicals.ts';
import { money, signedPct, weightPct, mixPercents, pointsAhead } from '../src/format.ts';

const LIMITS = { maxPositionBps: 1000n, stopLossBps: 800n, maxNewTradesPerDay: 3, dailyLossLimitBps: 200n };

test('sizing reproduces the NOVA proposal (screens 15, 17, 18)', () => {
  const plan = planBuy({ portfolioValueCents: 10_242_000n, weightBps: 400n, lastPriceMicros: 412_600_000n, limitBufferBps: 35n, stopLossBps: 800n, qtyStepMicros: 1000n });
  assert.equal(plan.notionalCents, 409_680n); // $4,096.80, shown as "$4,097"
  assert.equal(money(plan.notionalCents, true), '$4,097');
  assert.equal(plan.limitPriceMicros, 414_000_000n); // $414.00
  assert.equal(plan.qtyMicros, 9_895_000n); // 9.895 shares
  assert.equal(plan.maxCostCents, 409_653n); // $4,096.53
  assert.equal(plan.stopPriceMicros, 379_600_000n); // $379.60
  assert.equal(money(8_444_220n - plan.maxCostCents), '$80,345.67'); // cash after the order
});

test('the stop after a fill reproduces the MERI position (screen 04)', () => {
  assert.equal(stopPrice(185_000_000n, 800n), 170_200_000n); // $170.20
});

test('risk gate reproduces the five checks on Proposals (screen 15)', () => {
  const r = reviewRisk({ side: 'buy', heldValueCents: 0n, maxCostCents: 409_653n, portfolioValueCents: 10_242_000n, previousCloseValueCents: 10_262_525n, stopBps: 800n, brokerCanRestStop: true, approvedBuysToday: 0, killSwitchOn: false }, LIMITS);
  assert.equal(r.ok, true);
  assert.deepEqual(r.checks.map(c => c.value), ['4% of 10%', '\u22128%', '1 of 3', '0.2% of 2%', 'Off']);
});

test('risk gate blocks the ORBT proposal (screen 16)', () => {
  const r = reviewRisk({ side: 'buy', heldValueCents: 573_000n, maxCostCents: 656_040n, portfolioValueCents: 10_242_000n, previousCloseValueCents: 10_283_133n, stopBps: 800n, brokerCanRestStop: true, approvedBuysToday: 0, killSwitchOn: false }, LIMITS);
  assert.equal(r.ok, false);
  assert.equal(r.passed, 4);
  assert.equal(r.checks[0]!.value, 'Failed');
  assert.equal(r.checks[3]!.value, '0.4% of 2%');
  assert.equal(blockText(r.overByPts!), 'This purchase would exceed the limit by 2 percentage points.');
});

test('risk gate boundaries: exactly at each limit', () => {
  const base = { side: 'buy' as const, heldValueCents: 0n, portfolioValueCents: 10_000_000n, previousCloseValueCents: 10_000_000n, stopBps: 800n, brokerCanRestStop: true, approvedBuysToday: 0, killSwitchOn: false };
  assert.equal(reviewRisk({ ...base, maxCostCents: 1_000_000n }, LIMITS).checks[0]!.ok, true); // 10.00% passes
  assert.equal(reviewRisk({ ...base, maxCostCents: 1_000_100n }, LIMITS).checks[0]!.ok, false); // just over fails
  assert.equal(reviewRisk({ ...base, maxCostCents: 100n, approvedBuysToday: 2 }, LIMITS).checks[2]!.ok, true); // 3 of 3
  assert.equal(reviewRisk({ ...base, maxCostCents: 100n, approvedBuysToday: 3 }, LIMITS).checks[2]!.ok, false); // 4 of 3
  assert.equal(reviewRisk({ ...base, maxCostCents: 100n, portfolioValueCents: 9_800_100n }, LIMITS).checks[3]!.ok, true); // 1.99% loss
  assert.equal(reviewRisk({ ...base, maxCostCents: 100n, portfolioValueCents: 9_800_000n }, LIMITS).checks[3]!.ok, false); // 2.00% loss
  assert.equal(reviewRisk({ ...base, maxCostCents: 100n, stopBps: null }, LIMITS).checks[1]!.ok, false); // no stop
  assert.equal(reviewRisk({ ...base, maxCostCents: 100n, killSwitchOn: true }, LIMITS).ok, false);
});

test('grading reproduces the three recent calls (screen 20)', () => {
  const open = grade({ action: 'buy', referenceMicros: 414_000_000n, markMicros: 412_600_000n, bandBps: 200n, sessionsElapsed: 0, horizonSessions: 5 });
  assert.equal(open.label, 'Open');
  const kite = grade({ action: 'sell', referenceMicros: 25_100_000n, markMicros: 23_750_000n, bandBps: 200n, sessionsElapsed: 2, horizonSessions: 5 });
  assert.deepEqual([kite.label, kite.move, kite.final], ['Right', 'fell 5.4%', false]);
  const helx = grade({ action: 'hold', referenceMicros: 86_410_000n, markMicros: 88_140_000n, bandBps: 200n, sessionsElapsed: 3, horizonSessions: 5 });
  assert.deepEqual([helx.label, helx.move], ['Wrong', 'rose 2.0%']);
  assert.equal(grade({ action: 'hold', referenceMicros: 100_000_000n, markMicros: 101_990_000n, bandBps: 200n, sessionsElapsed: 5, horizonSessions: 5 }).label, 'Right');
});

test('technicals: a steadily rising series passes, a falling one fails, a short one has no signal', () => {
  const rising = Array.from({ length: 300 }, (_, k) => BigInt(100_000_000 + k * 400_000));
  const up = technicals(rising, 5);
  assert.equal(up.signal, '+');
  assert.equal(up.label, 'Pass');
  assert.match(up.text, /above the 200-day average, which has risen for \d+ weeks\./);
  const falling = Array.from({ length: 300 }, (_, k) => BigInt(300_000_000 - k * 400_000));
  assert.equal(technicals(falling, 5).signal, '-');
  assert.equal(technicals(rising.slice(0, 150), 5).signal, 'none');
});

test('formatting and portfolio sums reproduce screens 01, 03, 04 and 20', () => {
  assert.equal(money(10_242_000n), '$102,420.00');
  assert.equal(money(10_242_000n, true), '$102,420');
  assert.equal(signedPct(242n, 2), '+2.42%');
  assert.equal(signedPct(-290n, 1), '\u22122.9%');
  assert.equal(signedPct(596n, 2), '+5.96%');
  assert.equal(weightPct(784_080n, 10_242_000n), '7.66%');
  assert.deepEqual(mixPercents([784_080n, 573_000n, 440_700n]), [44, 32, 24]);
  assert.equal(784_080n + 573_000n + 440_700n, 1_797_780n); // invested $17,977.80
  assert.equal(1_797_780n + 8_444_220n, 10_242_000n); // invested + cash = value
  assert.equal(pointsAhead(242n, 110n), '+1.32 pts');
});
