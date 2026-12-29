import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_TECHNICALS_RULES, WEEK_CLOSES, technicals } from '../src/technicals.ts';
import { parseDecimal } from '../src/decimal.ts';

const usd = parseDecimal;
const flat = (n: number, price = '100'): bigint[] => Array.from({ length: n }, () => usd(price));

/**
 * `weeks` rising weeks then none before: the average rises in a week when the closes that enter the window add up to
 * more than the ones that leave it. Entering closes are 101 for `weeks` weeks; everything else is 100.
 */
const risingFor = (weeks: number, week: number, total = 300): bigint[] =>
  [...flat(total - weeks * week), ...flat(weeks * week, '101')];

test('the default rules are the ones in config/trading.json', () => {
  const { signals } = JSON.parse(readFileSync(new URL('../../../config/trading.json', import.meta.url), 'utf8'));
  assert.deepEqual(DEFAULT_TECHNICALS_RULES, { window: signals.TECHNICALS_WINDOW, risingWeeks: signals.TECHNICALS_RISING_WEEKS });
  assert.deepEqual(WEEK_CLOSES, { us_equity: 5, crypto: 7 });
});

test('NOVA reads as in the mockup (screens 09, 10, 15): 12% above, rising for 9 weeks, average $368.39', () => {
  // 250 closes. The last 45 (nine weeks) enter above the ones that leave; the week before them enters below. The 150 in
  // the middle are set so the 200 closes add up to 200 x 368.39 = 73,678.00.
  const leaving = flat(50, '360');
  const dip = flat(5, '350');
  const recent = [...flat(44, '400'), usd('412.60')];
  const middle = flat(150, '359');
  const sum = [...middle, ...dip, ...recent].reduce((a, b) => a + b, 0n);
  middle[0]! += usd('73678') - sum;
  const t = technicals([...leaving, ...middle, ...dip, ...recent], WEEK_CLOSES.us_equity);
  assert.equal(t.avg200, usd('368.39'));
  assert.equal(t.risingWeeks, 9);
  assert.equal(t.aboveBps, 1200n);
  assert.deepEqual([t.signal, t.label], ['+', 'Pass']);
  assert.equal(t.text, '12% above the 200-day average, which has risen for 9 weeks.');
});

test('rising weeks: four pass, three do not, for shares and coins', () => {
  for (const week of Object.values(WEEK_CLOSES)) {
    for (const [weeks, signal] of [[0, '='], [1, '='], [3, '='], [4, '+'], [5, '+']] as const) {
      const t = technicals(risingFor(weeks, week), week);
      assert.deepEqual([t.risingWeeks, t.signal], [weeks, signal], `${weeks} weeks of ${week}`);
    }
  }
});

test('a flat week ends the count', () => {
  const closes = [...flat(280), ...flat(5, '101'), ...flat(5), ...flat(10, '101')]; // up, flat, up, up
  assert.equal(technicals(closes, 5).risingWeeks, 2);
});

test('history: 199 closes give no signal, 200 do; four weeks of trend need 220', () => {
  assert.deepEqual(technicals(flat(199), 5), { signal: 'none', label: 'Not enough history', text: 'Not enough history for a 200-day average.' });
  assert.equal(technicals([], 5).signal, 'none');
  assert.equal(technicals(flat(200), 5).signal, '=');
  assert.equal(technicals(risingFor(4, 5, 219), 5).signal, '='); // only three weeks can be seen
  assert.equal(technicals(risingFor(4, 5, 220), 5).signal, '+');
  const falling = (n: number): bigint[] => [...flat(n - 20), ...flat(20, '99')];
  assert.equal(technicals(falling(219), 5).signal, '=');
  assert.equal(technicals(falling(220), 5).signal, '-');
});

test('the last close against the average is exact, one unit either side', () => {
  // 199 closes at 100 in the window; the average equals the last close only when that is 100 too.
  const at = (last: bigint, history: bigint[]) => technicals([...history.slice(0, -1), last], 5);
  const level = at(usd('100'), flat(300));
  assert.deepEqual([level.signal, level.aboveBps, level.text], ['=', 0n, '0% above the 200-day average, which is not rising.']);

  // Rising trend, last close dropped to just above, level with and just below the average of the other 199.
  const rising = risingFor(4, 5);
  const others = rising.slice(-200, -1).reduce((a, b) => a + b, 0n); // sum of 199
  const floor = others / 199n;
  assert.notEqual(others % 199n, 0n); // the average is not a whole unit, so rounding it would hide the difference
  assert.equal(at(floor + 1n, rising).signal, '+');
  assert.notEqual(at(floor, rising).signal, '+');
  assert.match(at(floor + 1n, rising).text, /^0% above /);
  assert.match(at(floor, rising).text, /^0% below /);
});

test('a close exactly at a rising or a falling average is Mixed', () => {
  const rising = technicals([...flat(280), ...flat(19, '299'), usd('119')], 5);
  assert.deepEqual([rising.avg200, rising.risingWeeks, rising.signal], [usd('119'), 4, '=']);
  const falling = technicals([...flat(280, '200'), ...flat(19, '1'), usd('181')], 5);
  assert.deepEqual([falling.avg200, falling.signal], [usd('181'), '=']);
});

test('fail needs both: below the average, and the average lower than four weeks ago', () => {
  const falling = [...flat(280), ...flat(20, '99')];
  assert.deepEqual([technicals(falling, 5).signal, technicals(falling, 5).label], ['-', 'Fail']);
  const aboveFalling = [...flat(280), ...flat(19, '99'), usd('110')]; // sum of the last 20 is still below 2,000
  assert.deepEqual([technicals(aboveFalling, 5).signal, technicals(aboveFalling, 5).label], ['=', 'Mixed']);
  const belowLevel = [...flat(280), ...flat(10, '101'), ...flat(10, '99')]; // the average is where it was four weeks ago
  assert.equal(technicals(belowLevel, 5).signal, '=');
  const belowRising = [...flat(280), ...flat(19, '101'), usd('90')];
  assert.equal(technicals(belowRising, 5).signal, '=');
});

test('the sentence: one week, and halves round up', () => {
  assert.equal(technicals(risingFor(1, 5), 5).text, '1% above the 200-day average, which has risen for 1 week.');
  // Window of 2, week of 1: 1 and 3 average 2, so the last close is 50% above; 5 and 3 average 4, 25% below.
  const rules = { window: 2, risingWeeks: 1 };
  assert.equal(technicals([1n, 3n], 1, rules).text, '50% above the 2-day average, which is not rising.');
  assert.equal(technicals([5n, 3n], 1, rules).text, '25% below the 2-day average, which is not rising.');
  assert.equal(technicals([199n, 201n], 1, rules).text, '1% above the 2-day average, which is not rising.'); // 0.50%
  assert.equal(technicals([1991n, 2009n], 1, rules).text, '0% above the 2-day average, which is not rising.'); // 0.45%
});

test('the smallest coins keep their precision', () => {
  const closes = [...flat(280, '0.00001234'), ...flat(20, '0.00001250')];
  const t = technicals(closes, 5);
  assert.equal(t.signal, '+');
  assert.equal(t.avg200, usd('0.000012356'));
});

test('bad input is refused', () => {
  assert.throws(() => technicals([...flat(200), 0n], 5), /above zero/);
  assert.throws(() => technicals(flat(200), 0), /week/);
  assert.throws(() => technicals(flat(200), 2.5), /week/);
});
