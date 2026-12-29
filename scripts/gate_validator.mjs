#!/usr/bin/env node
// Gate (Phase 3): the validator's table tests pass, and there are at least as many as the gate asks for.
import { runTests } from './gate_tests.mjs';

const min = Number(process.env.GATE_VALIDATOR_CASES_MIN || 40);
const { ok, passed } = runTests('test/agents/validate.test.ts');
console.log(`${passed} validator tests passed; the gate needs ${min}`);
process.exit(ok && passed >= min ? 0 : 1);
