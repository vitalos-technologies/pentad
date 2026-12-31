import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ticket } from '../src/ticket.ts';

const of = { limit_price: '414.00', qty_step: '0.001', value_cents: 10_242_000, cash_cents: 8_444_220, held_cents: null, max_position_bps: 1000 };

test('an amount buys what it pays for at the highest price, rounded down to the step', () => {
  const { most, order } = ticket(of, 409_600n);
  assert.deepEqual([most, order], [1_024_200n, { qty: '9.893', limit: '414.00', costCents: 409_571n, weightBps: 399n }]);
  assert.ok(order!.costCents <= 409_600n);
});

test('the most is what one name may still grow by, or the cash when that is less', () => {
  assert.equal(ticket({ ...of, held_cents: 784_080 }, 0n).most, 240_120n);
  assert.equal(ticket({ ...of, cash_cents: 5_000 }, 0n).most, 5_000n);
  assert.equal(ticket({ ...of, held_cents: 1_100_000 }, 0n).most, 0n);
});

test('an amount below one step buys nothing', () => {
  assert.equal(ticket(of, 0n).order, null);
  assert.equal(ticket(of, 41n).order, null);
});
