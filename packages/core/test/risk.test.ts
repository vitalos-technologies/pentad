// RSK-001: the risk gate's table. Each row changes a clean buy or sell and names the check that must fail, or null when
// all five must pass. Every boundary has a row on both sides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE, parseDecimal as usd } from '../src/decimal.ts';
import { blockText, reviewRisk, type CheckKey, type RiskInput, type RiskLimits } from '../src/risk.ts';
import { CENT, SHARE_PRICE_STEPS, costCents, singleStep, stopPrice } from '../src/sizing.ts';

const LIMITS: RiskLimits = { maxPositionBps: 1000n, stopLossBps: 800n, maxNewTradesPerDay: 3, dailyLossLimitBps: 200n };
/** An order that costs exactly this many cents: that many hundredths of a unit, at $1 each. */
const costing = (cents: bigint) => ({ qty: cents * CENT, limitPrice: ONE });
/** A holding worth exactly this many cents at the $50 reference price. */
const holding = (cents: bigint) => ({ heldQty: (cents * CENT) / 50n });
// A $100,000 portfolio, a $4,000 buy of a $50 share with its stop at $46.
const BUY: RiskInput = {
  side: 'buy', proposalId: 'p1', heldQty: 0n, ...costing(400_000n), portfolioValueCents: 10_000_000n, previousCloseValueCents: 10_000_000n,
  netFlowsCents: 0n, buysStopped: false, referencePrice: usd('50'), stopPrice: usd('46'), priceSteps: SHARE_PRICE_STEPS, brokerCanRestStop: true,
  approvedBuyIdsToday: [], killSwitchOn: false,
};
const SELL: RiskInput = { ...BUY, side: 'sell', heldQty: 80n * ONE, qty: null, limitPrice: null, referencePrice: null, stopPrice: null, priceSteps: null, brokerCanRestStop: null };

type Bad = { [K in keyof RiskInput]?: unknown } & { /** Not inputs: the gate must ignore them. */ maxCostCents?: bigint; heldValueCents?: bigint };
type Case = [name: string, base: RiskInput, change: Bad, fails: CheckKey | null, value?: string];
const CASES: Case[] = [
  ['a clean buy', BUY, {}, null, '4% of 10%'],
  ['a clean sell', SELL, {}, null, '0% of 10%'],
  // 1. Position limit
  ['exactly 10%', BUY, costing(1_000_000n), null, '10% of 10%'],
  ['one cent over 10%', BUY, costing(1_000_001n), 'position_limit', 'Failed'],
  ['one cent under 10%', BUY, costing(999_999n), null],
  ['a leftover of a cent beside a buy of exactly 10%', BUY, { ...costing(1_000_000n), heldQty: 1n }, 'position_limit'],
  ['held value and cost together at 10%', BUY, holding(600_000n), null],
  ['held value and cost together a cent over', BUY, holding(600_001n), 'position_limit'],
  ['a portfolio one cent too small for the cost', BUY, { ...costing(1_000_000n), portfolioValueCents: 9_999_999n }, 'position_limit'],
  ['a weight of 4.499%, rounded once', BUY, costing(449_900n), null, '4% of 10%'],
  ['a weight of 4.5%', BUY, costing(450_000n), null, '5% of 10%'],
  ['a cost bigger than the portfolio', BUY, costing(20_000_000n), 'position_limit'],
  ['a cost of one cent', BUY, costing(1n), null, '0% of 10%'],
  ['a cost a fraction of a cent over 10%', BUY, { qty: 1_000_000n * CENT + 1n }, 'position_limit', 'Failed'],
  ['a quantity of zero', BUY, { qty: 0n }, 'position_limit', 'Unknown'],
  ['a negative quantity', BUY, { qty: -ONE }, 'position_limit', 'Unknown'],
  ['no quantity', BUY, { qty: null }, 'position_limit', 'Unknown'],
  ['a quantity that is a plain number', BUY, { qty: 4000 }, 'position_limit', 'Unknown'],
  ['a limit price of zero', BUY, { limitPrice: 0n }, 'position_limit', 'Unknown'],
  ['a negative limit price', BUY, { limitPrice: -ONE }, 'position_limit', 'Unknown'],
  ['no limit price', BUY, { limitPrice: null }, 'position_limit', 'Unknown'],
  ['ten times the quantity, whatever cost is stated beside it', BUY, { qty: usd('98.95'), limitPrice: usd('414'), portfolioValueCents: 10_242_000n, maxCostCents: 409_653n }, 'position_limit', 'Failed'],
  ['1,000 units at $100 already held, stated as worth 99 cents', BUY, { heldQty: 1000n * ONE, qty: ONE, limitPrice: usd('100'), heldValueCents: 99n }, 'position_limit', 'Failed'],
  ['a holding is valued at the order\'s limit price: 99 units and one more at $100 are 10%', BUY, { heldQty: 99n * ONE, qty: ONE, limitPrice: usd('100') }, null, '10% of 10%'],
  ['a limit far below the reference does not shrink what is held', BUY, { heldQty: 300n * ONE, qty: ONE, limitPrice: usd('0.01') }, 'position_limit', 'Failed'],
  ['a hundredth of a cent over, with what is held', BUY, { heldQty: 99n * ONE + 1_000n, qty: ONE, limitPrice: usd('100') }, 'position_limit', 'Failed'],
  ['a negative holding', BUY, { heldQty: -1n }, 'position_limit'],
  ['no held quantity', BUY, { heldQty: null }, 'position_limit'],
  ['a sell of a holding grown past the limit', SELL, { heldQty: 400n * ONE }, null, '0% of 10%'],
  ['a sell of nothing', SELL, { heldQty: 0n }, 'position_limit', 'Failed'],
  ['a sell with the portfolio value unknown', SELL, { portfolioValueCents: null }, null, '0% of 10%'],
  ['a sell with a portfolio value of nothing', SELL, { portfolioValueCents: 0n }, null, '0% of 10%'],
  ['a sell of nothing with the portfolio value unknown', SELL, { portfolioValueCents: null, heldQty: 0n }, 'position_limit', 'Failed'],
  ['a sell of a short position', SELL, { heldQty: -1n }, 'position_limit', 'Unknown'],
  ['a sell with the held quantity unknown', SELL, { heldQty: undefined }, 'position_limit', 'Unknown'],
  // 2. Stop-loss
  ['the stop at 8%', BUY, {}, null],
  ['a stop one step too high', BUY, { stopPrice: usd('46.01') }, 'stop_loss', 'Failed'],
  ['a stop one step too low', BUY, { stopPrice: usd('45.99') }, 'stop_loss', 'Failed'],
  ['a stop at the reference', BUY, { stopPrice: usd('50') }, 'stop_loss'],
  ['a stop above the reference', BUY, { stopPrice: usd('54') }, 'stop_loss'],
  ['no stop', BUY, { stopPrice: null }, 'stop_loss', 'Missing'],
  ['a stop of zero', BUY, { stopPrice: 0n }, 'stop_loss', 'Failed'],
  ['a negative stop', BUY, { stopPrice: -usd('46') }, 'stop_loss'],
  ['a coin whose stop rounds to zero on a share\'s step', BUY, { referencePrice: usd('0.00001234'), stopPrice: 0n }, 'stop_loss', 'Failed'],
  ['the same coin on its own step', BUY, { referencePrice: usd('0.00001234'), stopPrice: usd('0.00001135'), priceSteps: singleStep(usd('0.00000001')) }, null],
  ['a stop that rounds up to the reference', BUY, { referencePrice: usd('0.01'), stopPrice: usd('0.01') }, 'stop_loss'],
  ['no reference price', BUY, { referencePrice: null }, 'stop_loss', 'Unknown'],
  ['a reference price of zero', BUY, { referencePrice: 0n }, 'stop_loss', 'Unknown'],
  ['no price step', BUY, { priceSteps: null }, 'stop_loss', 'Unknown'],
  ['a price step of zero', BUY, { priceSteps: singleStep(0n) }, 'stop_loss', 'Unknown'],
  ['only the high price step missing', BUY, { priceSteps: { ...SHARE_PRICE_STEPS, high: 0n } }, 'stop_loss', 'Unknown'],
  ['only the low price step missing', BUY, { priceSteps: { ...SHARE_PRICE_STEPS, low: 0n } }, 'stop_loss', 'Unknown'],
  ['only the price step threshold missing', BUY, { priceSteps: { ...SHARE_PRICE_STEPS, threshold: undefined } }, 'stop_loss', 'Unknown'],
  ['a broker that cannot rest the stop', BUY, { brokerCanRestStop: false }, 'stop_loss', 'Failed'],
  ['a broker that might not rest the stop', BUY, { brokerCanRestStop: null }, 'stop_loss'],
  ['a broker answer that is only truthy', BUY, { brokerCanRestStop: 1 }, 'stop_loss'],
  // 3. New trades
  ['the third buy', BUY, { approvedBuyIdsToday: ['a', 'b'] }, null, '3 of 3'],
  ['the fourth buy', BUY, { approvedBuyIdsToday: ['a', 'b', 'c'] }, 'new_trades', '4 of 3'],
  ['the third buy at confirm, itself already approved', BUY, { approvedBuyIdsToday: ['a', 'b', 'p1'] }, null, '3 of 3'],
  ['the fourth buy at confirm, itself already approved', BUY, { approvedBuyIdsToday: ['a', 'b', 'c', 'p1'] }, 'new_trades', '4 of 3'],
  ['one approval listed twice', BUY, { approvedBuyIdsToday: ['a', 'a', 'b'] }, null, '3 of 3'],
  ['no list of approvals', BUY, { approvedBuyIdsToday: null }, 'new_trades', 'Unknown'],
  ['a count in place of the list', BUY, { approvedBuyIdsToday: 0 }, 'new_trades', 'Unknown'],
  ['a missing id in the list', BUY, { approvedBuyIdsToday: [undefined] }, 'new_trades', 'Unknown'],
  ['an order with no id', BUY, { proposalId: '' }, 'new_trades', 'Unknown'],
  ['a sell after three buys', SELL, { approvedBuyIdsToday: ['a', 'b', 'c'] }, null, 'n/a'],
  // 4. Daily loss
  ['a gain', BUY, { portfolioValueCents: 10_500_000n }, null, '0.0% of 2%'],
  ['a loss one cent under 2%', BUY, { portfolioValueCents: 9_800_001n }, null, '2.0% of 2%'],
  ['a loss of exactly 2%', BUY, { portfolioValueCents: 9_800_000n }, 'daily_loss', '2.0% of 2%'],
  ['a loss one cent over 2%', BUY, { portfolioValueCents: 9_799_999n }, 'daily_loss'],
  ['a sell after a loss of exactly 2%', SELL, { portfolioValueCents: 9_800_000n }, null, 'n/a'],
  ['a sell after a loss of half', SELL, { portfolioValueCents: 5_000_000n }, null, 'n/a'],
  ['a sell while buys are stopped', SELL, { buysStopped: true }, null, 'n/a'],
  ['a sell with the stop on buys unknown', SELL, { buysStopped: null }, null, 'n/a'],
  ['a sell with the previous close unknown', SELL, { previousCloseValueCents: null }, null, 'n/a'],
  ['a buy while buys are stopped, the value recovered', BUY, { buysStopped: true, portfolioValueCents: 10_500_000n }, 'daily_loss', 'Stopped'],
  ['a buy with the stop on buys unknown', BUY, { buysStopped: null }, 'daily_loss', 'Unknown'],
  ['a buy with the stop on buys left out', BUY, { buysStopped: undefined }, 'daily_loss', 'Unknown'],
  ['a buy with the stop on buys only falsy', BUY, { buysStopped: 0 }, 'daily_loss', 'Unknown'],
  ['a sell on a loss day with the kill switch on', SELL, { portfolioValueCents: 9_000_000n, killSwitchOn: true }, 'kill_switch', 'On'],
  ['a deposit hiding a 2% loss', BUY, { portfolioValueCents: 10_300_000n, netFlowsCents: 500_000n }, 'daily_loss', '2.0% of 2%'],
  ['a deposit and a loss one cent under 2%', BUY, { portfolioValueCents: 10_300_001n, netFlowsCents: 500_000n }, null],
  ['a withdrawal that is not a loss', BUY, { portfolioValueCents: 9_000_000n, netFlowsCents: -1_000_000n }, null, '0.0% of 2%'],
  ['after a large withdrawal, one cent under 2% of what was left', BUY, { ...costing(1n), netFlowsCents: -9_000_000n, portfolioValueCents: 980_001n }, null, '2.0% of 2%'],
  ['after a large withdrawal, exactly 2% of what was left', BUY, { ...costing(1n), netFlowsCents: -9_000_000n, portfolioValueCents: 980_000n }, 'daily_loss', '2.0% of 2%'],
  ['a 10% loss on what a withdrawal left', BUY, { ...costing(1n), netFlowsCents: -9_000_000n, portfolioValueCents: 900_000n }, 'daily_loss', '10.0% of 2%'],
  ['after a large deposit, one cent under 2% of the money before it', BUY, { netFlowsCents: 90_000_000n, portfolioValueCents: 99_800_001n }, null, '2.0% of 2%'],
  ['after a large deposit, exactly 2% of the money before it', BUY, { netFlowsCents: 90_000_000n, portfolioValueCents: 99_800_000n }, 'daily_loss', '2.0% of 2%'],
  ['everything withdrawn', BUY, { netFlowsCents: -10_000_000n }, 'daily_loss', 'Unknown'],
  ['all but a cent withdrawn', BUY, { netFlowsCents: -9_999_999n }, null],
  ['no record of deposits', BUY, { netFlowsCents: null }, 'daily_loss', 'Unknown'],
  ['no previous close', BUY, { previousCloseValueCents: null }, 'daily_loss', 'Unknown'],
  ['a previous close of zero', BUY, { previousCloseValueCents: 0n }, 'daily_loss', 'Unknown'],
  // 5. Kill switch
  ['the switch on, a buy', BUY, { killSwitchOn: true }, 'kill_switch', 'On'],
  ['the switch on, a sell', SELL, { killSwitchOn: true }, 'kill_switch', 'On'],
  ['the switch state null', BUY, { killSwitchOn: null }, 'kill_switch', 'Unknown'],
  ['the switch state undefined', BUY, { killSwitchOn: undefined }, 'kill_switch', 'Unknown'],
  ['the switch state only falsy', BUY, { killSwitchOn: 0 }, 'kill_switch', 'Unknown'],
];

const ORDER: CheckKey[] = ['position_limit', 'stop_loss', 'new_trades', 'daily_loss', 'kill_switch'];

test('the table has at least the 60 cases the gate asks for', () => assert.ok(CASES.length >= 60, String(CASES.length)));

for (const [name, base, change, fails, value] of CASES) {
  test(`risk gate: ${name}: ${fails ?? 'passes'}`, () => {
    const r = reviewRisk({ ...base, ...change } as RiskInput, LIMITS);
    assert.deepEqual(r.checks.map(c => c.key), ORDER);
    assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.key), fails ? [fails] : []);
    assert.deepEqual([r.ok, r.passed, r.of], [fails === null, fails ? 4 : 5, 5]);
    for (const c of r.checks) assert.equal(!c.ok, Boolean(c.title && c.text), `${c.key} says why exactly when it fails`);
    if (value !== undefined) assert.ok(r.checks.some(c => c.value === value && (fails === null || c.key === fails)), `no "${value}" in ${r.checks.map(c => c.value).join(', ')}`);
  });
}

test('a missing figure has a title of its own: no limit is called reached, and nothing is said to be so that nobody could read', () => {
  const titles: [CheckKey, Bad, string][] = [
    ['position_limit', { heldQty: null }, 'Position size not known'],
    ['position_limit', { limitPrice: null }, 'Position size not known'],
    ['stop_loss', { referencePrice: null }, 'Stop-loss not known'],
    ['new_trades', { approvedBuyIdsToday: null }, 'Daily trades not known'],
    ['daily_loss', { previousCloseValueCents: null }, 'Daily loss not known'],
    ['daily_loss', { buysStopped: null }, 'Daily loss not known'],
    ['daily_loss', { netFlowsCents: -10_000_000n }, 'Daily loss not known'],
    ['kill_switch', { killSwitchOn: null }, 'Kill switch not known'],
  ];
  for (const [key, change, title] of titles) {
    const failed = reviewRisk({ ...BUY, ...change } as RiskInput, LIMITS).checks.filter(c => !c.ok);
    assert.deepEqual(failed.map(c => [c.key, c.title, c.text]), [[key, title, 'A figure this check needs is missing, so the order is blocked.']]);
  }
});

test('an unknown portfolio value fails both checks that need it', () => {
  for (const portfolioValueCents of [null, 0n, -1n]) {
    const r = reviewRisk({ ...BUY, portfolioValueCents }, LIMITS);
    assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.key), ['position_limit', 'daily_loss']);
  }
});

test('a side that is neither buy nor sell is blocked', () => {
  const r = reviewRisk({ ...BUY, side: 'short' } as unknown as RiskInput, LIMITS);
  assert.equal(r.ok, false);
});

test('nothing at all is blocked five times, without throwing', () => {
  assert.equal(reviewRisk({} as RiskInput, {} as RiskLimits).passed, 0);
  assert.equal(reviewRisk({ ...BUY, killSwitchOn: null }, {} as RiskLimits).passed, 0);
});

test('a missing or impossible limit blocks', () => {
  const cases: [Partial<Record<keyof RiskLimits, unknown>>, CheckKey][] = [
    [{ maxPositionBps: undefined }, 'position_limit'], [{ maxPositionBps: 0n }, 'position_limit'], [{ maxPositionBps: 10_001n }, 'position_limit'],
    [{ stopLossBps: undefined }, 'stop_loss'], [{ stopLossBps: 0n }, 'stop_loss'],
    [{ maxNewTradesPerDay: undefined }, 'new_trades'], [{ maxNewTradesPerDay: NaN }, 'new_trades'], [{ maxNewTradesPerDay: 0 }, 'new_trades'],
    [{ dailyLossLimitBps: undefined }, 'daily_loss'], [{ dailyLossLimitBps: -1n }, 'daily_loss'],
  ];
  for (const [change, key] of cases) {
    const r = reviewRisk(BUY, { ...LIMITS, ...change } as RiskLimits);
    assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.key), [key], key);
  }
});

test('the edges of a usable limit', () => {
  assert.equal(reviewRisk({ ...BUY, ...costing(10_000_000n) }, { ...LIMITS, maxPositionBps: 10_000n }).ok, true); // 100% is a limit
  const value = (maxNewTradesPerDay: number) => reviewRisk(BUY, { ...LIMITS, maxNewTradesPerDay }).checks[2]!.value;
  assert.deepEqual([0, -1, NaN, 2.5].map(value), ['1 of 0', 'Unknown', 'Unknown', 'Unknown']);
});

test('the reasons are built from the numbers (RSK-004)', () => {
  const why = (change: Partial<RiskInput>, limits = LIMITS): (string | undefined)[] => {
    const c = reviewRisk({ ...BUY, ...change }, limits).checks.find(x => !x.ok)!;
    return [c.title, c.text];
  };
  const over = (pts: string) => ['Position too large', `This purchase would exceed the limit by ${pts}.`];
  assert.deepEqual(why(costing(1_000_001n)), over('less than 1 percentage point'));
  assert.deepEqual(why(costing(1_049_999n)), over('less than 1 percentage point'));
  assert.deepEqual(why(costing(1_050_000n)), over('1 percentage point'));
  assert.deepEqual(why(costing(1_149_999n)), over('1 percentage point'));
  assert.deepEqual(why(costing(1_150_000n)), over('2 percentage points'));
  assert.equal(blockText(3n), 'This purchase would exceed the limit by 3 percentage points.');
  assert.deepEqual(why({ stopPrice: null }), ['No stop-loss', 'The order carries no stop price.']);
  assert.deepEqual(why({ stopPrice: usd('45') }), ['No stop-loss', "The order's stop price is not 8% below its reference price."]);
  assert.deepEqual(why({ approvedBuyIdsToday: ['a', 'b', 'c'] }), ['Daily trade limit reached', 'This would be new trade 4 today. The limit is 3.']);
  assert.deepEqual(why({ portfolioValueCents: 9_690_000n }), ['Daily loss limit reached', 'The portfolio is down 3.1% today. The limit is 2%.']);
  assert.deepEqual(why({ portfolioValueCents: 9_690_000n }, { ...LIMITS, dailyLossLimitBps: 250n }), ['Daily loss limit reached', 'The portfolio is down 3.1% today. The limit is 2.5%.']);
  assert.deepEqual(why({ buysStopped: true }), ['Daily loss limit reached', "The 2% daily loss limit was reached. Buys are stopped until the next day's evening run has finished."]);
  assert.deepEqual(why({ killSwitchOn: true }), ['Trading is stopped', 'The kill switch is on.']);
});

test('whatever passes is inside every limit, over many mixed inputs', () => {
  let seed = 7; // a fixed sequence, so a failure repeats
  const pick = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
  let passed = 0;
  for (let k = 0; k < 5000; k++) {
    const referencePrice = BigInt(1 + pick(200_000)) * (ONE / 100n);
    const cost = BigInt(pick(900_000));
    const highest = referencePrice > ONE ? referencePrice : ONE;
    const heldQty = (BigInt(pick(900_000)) * CENT * ONE) / highest;
    const held = costCents(heldQty, highest);
    const i: RiskInput = {
      ...BUY,
      heldQty, ...costing(cost), portfolioValueCents: 9_700_000n + BigInt(pick(500_000)),
      netFlowsCents: BigInt(pick(200_000) - 100_000), referencePrice, stopPrice: stopPrice(referencePrice, 800n, SHARE_PRICE_STEPS) - BigInt(pick(3) === 0 ? ONE / 100n : 0),
      approvedBuyIdsToday: ['a', 'b', 'c', 'd'].slice(0, pick(5)), killSwitchOn: pick(5) === 0, buysStopped: pick(5) === 0,
    };
    if (!reviewRisk(i, LIMITS).ok) continue;
    passed++;
    assert.ok((held + cost) * 10n <= i.portfolioValueCents!);
    assert.ok((10_000_000n + i.netFlowsCents! - i.portfolioValueCents!) * 50n < 10_000_000n);
    assert.ok(i.stopPrice! > 0n && i.stopPrice! < referencePrice);
    assert.ok(i.approvedBuyIdsToday!.length <= 2 && !i.killSwitchOn && !i.buysStopped);
  }
  assert.ok(passed > 200, `only ${passed} passed, so the test proves little`);
});
