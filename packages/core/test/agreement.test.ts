import test from 'node:test';
import assert from 'node:assert/strict';
import { agreement } from '../src/agreement.ts';

test('how many checks point the way the call does (APP-110)', () => {
  assert.deepEqual(agreement('buy', ['+', '+', '+']), { count: 3, of: 3 }); // screen 09
  assert.deepEqual(agreement('buy', ['+', '=', '-']), { count: 1, of: 3 });
  assert.deepEqual(agreement('hold', ['+', '=', '=']), { count: 2, of: 3 });
  assert.deepEqual(agreement('sell', ['-', 'none', '+']), { count: 1, of: 2 });
  assert.deepEqual(agreement('sell', ['none', 'none', 'none']), { count: 0, of: 0 });
  assert.deepEqual(agreement(null, ['+', '+', '+']), { count: 0, of: 0 });
});
