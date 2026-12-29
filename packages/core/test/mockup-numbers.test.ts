// TST-004: the numbers in the Owner's mockup are tests. If a rule changes and one of these fails, either the rule is
// wrong or the mockup's sample data no longer describes the product; decide which before touching the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE, parseDecimal as usd } from '../src/decimal.ts';
import { CENT, SHARE_PRICE_STEPS, planBuy, singleStep, stopPrice } from '../src/sizing.ts';
import { reviewRisk, type RiskInput } from '../src/risk.ts';
import { grade, hitRate } from '../src/grading.ts';
import { maxDrawdownBps, sinceStartBps } from '../src/scorecard.ts';
import { technicals } from '../src/technicals.ts';
import { money, signedPct, weightPct, mixPercents, pointsAhead } from '../src/format.ts';

const LIMITS = { maxPositionBps: 1000n, stopLossBps: 800n, maxNewTradesPerDay: 3, dailyLossLimitBps: 200n };

/** An order that costs exactly this many cents. */
const costing = (cents: bigint) => ({ qty: cents * CENT, limitPrice: ONE });
/** What every risk case below shares: a clean day, with NOVA's prices from screen 17. */
const CLEAN: RiskInput = {
  side: 'buy', proposalId: 'p1', heldValueCents: 0n, ...costing(100n), portfolioValueCents: 10_000_000n, previousCloseValueCents: 10_000_000n,
  netFlowsCents: 0n, buysStopped: false, referencePrice: usd('412.60'), stopPrice: usd('379.60'), priceSteps: SHARE_PRICE_STEPS, brokerCanRestStop: true,
  approvedBuyIdsToday: [], killSwitchOn: false,
};

test('sizing reproduces the NOVA proposal (screens 15, 17, 18)', () => {
  const plan = planBuy({ portfolioValueCents: 10_242_000n, weightBps: 400n, referencePrice: usd('412.60'), limitBufferBps: 35n, stopLossBps: 800n, qtyStep: ONE / 1000n, priceSteps: SHARE_PRICE_STEPS });
  assert.equal(plan.notionalCents, 409_680n); // $4,096.80, shown as "$4,097"
  assert.equal(money(plan.notionalCents, true), '$4,097');
  assert.equal(plan.limitPrice, usd('414.00'));
  assert.equal(plan.qty, usd('9.895'));
  assert.equal(plan.maxCostCents, 409_653n); // $4,096.53
  assert.equal(plan.stopPrice, usd('379.60'));
  assert.equal(money(8_444_220n - plan.maxCostCents), '$80,345.67'); // cash after the order
});

test('the stops after a fill reproduce the three positions (screen 04)', () => {
  assert.equal(stopPrice(usd('185.00'), 800n, SHARE_PRICE_STEPS), usd('170.20')); // MERI
  assert.equal(stopPrice(usd('54.00'), 800n, singleStep(usd('0.01'))), usd('49.68')); // ORBT, a coin
  assert.equal(stopPrice(usd('90.00'), 800n, SHARE_PRICE_STEPS), usd('82.80')); // HELX
});

test('risk gate reproduces the five checks on Proposals (screen 15)', () => {
  const r = reviewRisk({ ...CLEAN, qty: usd('9.895'), limitPrice: usd('414.00'), portfolioValueCents: 10_242_000n, previousCloseValueCents: 10_262_525n }, LIMITS);
  assert.equal(r.ok, true);
  assert.deepEqual(r.checks.map(c => c.value), ['4% of 10%', '\u22128%', '1 of 3', '0.2% of 2%', 'Off']);
});

test('risk gate blocks the ORBT proposal (screen 16)', () => {
  const r = reviewRisk({ ...CLEAN, heldValueCents: 573_000n, ...costing(656_040n), portfolioValueCents: 10_242_000n, previousCloseValueCents: 10_283_133n, referencePrice: usd('57.30'), stopPrice: usd('52.72'), priceSteps: singleStep(usd('0.01')) }, LIMITS);
  assert.equal(r.ok, false);
  assert.equal(r.passed, 4);
  assert.deepEqual(r.checks.map(c => c.value), ['Failed', '\u22128%', '1 of 3', '0.4% of 2%', 'Off']);
  assert.equal(r.checks[0]!.title, 'Position too large');
  assert.equal(r.checks[0]!.text, 'This purchase would exceed the limit by 2 percentage points.');
});

test('risk gate boundaries: exactly at each limit', () => {
  const ok = (change: Partial<RiskInput>, check: number): boolean => reviewRisk({ ...CLEAN, ...change }, LIMITS).checks[check]!.ok;
  assert.equal(ok(costing(1_000_000n), 0), true); // 10.00% passes
  assert.equal(ok(costing(1_000_100n), 0), false); // just over fails
  assert.equal(ok({ approvedBuyIdsToday: ['a', 'b'] }, 2), true); // 3 of 3
  assert.equal(ok({ approvedBuyIdsToday: ['a', 'b', 'c'] }, 2), false); // 4 of 3
  assert.equal(ok({ portfolioValueCents: 9_800_100n }, 3), true); // 1.99% loss
  assert.equal(ok({ portfolioValueCents: 9_800_000n }, 3), false); // 2.00% loss
  assert.equal(ok({ stopPrice: null }, 1), false); // no stop
  assert.equal(reviewRisk({ ...CLEAN, killSwitchOn: true }, LIMITS).ok, false);
});

test('grading reproduces the three recent calls (screen 20)', () => {
  const at = { bandBps: 200n, horizonSessions: 5 };
  const open = grade({ ...at, action: 'buy', referencePrice: usd('414.00'), markPrice: usd('412.60'), sessionsElapsed: 0 });
  assert.equal(open.label, 'Open');
  const kite = grade({ ...at, action: 'sell', referencePrice: usd('25.10'), markPrice: usd('23.75'), sessionsElapsed: 2 });
  assert.deepEqual([kite.label, kite.move, kite.final], ['Right', 'fell 5.4%', false]);
  const helx = grade({ ...at, action: 'hold', referencePrice: usd('86.41'), markPrice: usd('88.14'), sessionsElapsed: 3 });
  assert.deepEqual([helx.label, helx.move], ['Wrong', 'rose 2.0%']);
  assert.equal(grade({ ...at, action: 'hold', referencePrice: usd('100'), markPrice: usd('101.99'), sessionsElapsed: 5 }).label, 'Right');
});

test('the scorecard reproduces screen 20', () => {
  assert.equal(signedPct(sinceStartBps(10_242_000n, 10_000_000n), 2), '+2.42%');
  assert.equal(signedPct(maxDrawdownBps([10_000_000n, 10_250_000n, 9_829_750n, 10_242_000n]), 1), '\u22124.1%');
  const grades = Array.from({ length: 42 }, (_, k) => ({ state: k < 24 ? 'right' as const : 'wrong' as const, final: true }));
  assert.deepEqual(hitRate(grades), { right: 24, total: 42, text: '57%', detail: '24 of 42 calls correct' });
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
