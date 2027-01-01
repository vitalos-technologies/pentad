import assert from 'node:assert/strict';
import { test } from 'node:test';
import { centsOf, ticket } from '../src/ticket.ts';

const of = { limit_price: '414.00', qty_step: '0.001', value_cents: 10_242_000, cash_cents: 8_444_220, max_position_bps: 1000 };

test('an amount buys what it pays for at the highest price, rounded down to the step', () => {
  const { most, order } = ticket(of, 409_600n);
  assert.deepEqual([most, order], [1_024_200n, { qty: '9.893', limit: '414.00', costCents: 409_571n, weightBps: 399n }]);
  assert.ok(order!.costCents <= 409_600n);
});

test('the most is what one name may be, or the cash when that is less', () => {
  assert.equal(ticket(of, 0n).most, 1_024_200n);
  assert.equal(ticket({ ...of, cash_cents: 5_000 }, 0n).most, 5_000n);
  assert.equal(ticket({ ...of, cash_cents: -5_000 }, 0n).most, 0n);
});

test('the most itself fits, and one cent over costs no more than the most until it buys the next step', () => {
  const { most, order } = ticket(of, 1_024_200n);
  assert.ok(order!.costCents <= most && order!.weightBps <= 1_000n);
  assert.deepEqual(ticket(of, 1_024_201n).order, order);
  assert.ok(ticket(of, 1_024_200n + 42n).order!.costCents > order!.costCents);
});

test('an account that is worth nothing buys nothing', () => {
  assert.deepEqual(ticket({ ...of, value_cents: 0, cash_cents: 0 }, 409_600n), { most: 0n, order: null });
});

test('what is typed is read in cents, and what is no amount is nothing', () => {
  for (const [typed, cents] of [['4096', 409_600n], ['4096.5', 409_650n], ['4096.05', 409_605n], ['.5', 50n], ['7.', 700n], ['', 0n], ['.', 0n], ['abc', 0n], ['-5', 0n], ['1.234', 0n], ['99999999.99', 9_999_999_999n]] as const) assert.equal(centsOf(typed), cents, typed);
});

test('an amount below one step buys nothing', () => {
  assert.equal(ticket(of, 0n).order, null);
  assert.equal(ticket(of, 41n).order, null);
});
