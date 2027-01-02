#!/usr/bin/env node
// Gate (Phase 13): of the matches that count, enough were about the right name on the sample (INT-021). scripts/intel measures it, and
// config/intel-matching.json holds what came out. The low end of the 95% range has to reach the target too, so a small lucky sample doesn't pass.
import fs from 'node:fs';

const min = Number(process.env.GATE_MATCHES_RIGHT_MIN_PCT || 95), m = JSON.parse(fs.readFileSync(new URL('../config/intel-matching.json', import.meta.url), 'utf8'));
console.log(`${m.precision_pct}% of ${m.sample} matches right (from ${m.precision_95[0]}% to ${m.precision_95[1]}%), ${m.recall_pct}% found; the gate needs ${min}%`);
process.exit(m.sample >= 400 && m.precision_pct >= min && m.precision_95[0] >= min ? 0 : 1);
