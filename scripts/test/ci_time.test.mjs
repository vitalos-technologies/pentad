import test from 'node:test';
import assert from 'node:assert/strict';
import { wallSeconds } from '../gate_ci_time.mjs';

const job = (from, to, conclusion = 'success', status = 'completed') => ({ status, conclusion, started_at: `2026-12-29T10:${from}Z`, completed_at: status === 'completed' ? `2026-12-29T10:${to}Z` : null });
test('measures from the first start to the last end, not the sum', () => assert.equal(wallSeconds([job('00:00', '02:00'), job('00:10', '04:59')]), 299));
test('skipped and unfinished jobs do not count', () => assert.equal(wallSeconds([job('00:00', '01:00'), job('09:00', '09:00', 'skipped'), job('02:00', '', null, 'in_progress')]), 60));
test('nothing finished is an error, never a pass', () => assert.throws(() => wallSeconds([])));
