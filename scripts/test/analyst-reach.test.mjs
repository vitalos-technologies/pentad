// INT-040, ADR-044: what the analyst's reports say is for their page alone. No alert, no manager and no other model ever gets one.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), INTEL = 'services/worker/src/intel';
const files = ['services/worker/src', 'packages/core/src'].flatMap(dir => readdirSync(path.join(root, dir), { recursive: true }).filter(f => f.endsWith('.ts')).map(f => `${dir}/${f}`));
const text = f => readFileSync(path.join(root, f), 'utf8');

test('INT-040: a report is read by the two files behind its page, by its own job, and for the time of the newest', () => {
  assert.deepEqual(files.filter(f => text(f).includes('intel_reports')).sort(), [`${INTEL}/analyst/job-analyst.ts`, `${INTEL}/answer-rows.ts`, `${INTEL}/answers.ts`, 'services/worker/src/routes/now.ts']);
  // Its own job never reads what one said, only when and about what it was asked.
  assert.doesNotMatch(text(`${INTEL}/analyst/job-analyst.ts`), /SELECT[^`']*\b(body|\*)[^`']*FROM intel_reports/);
});
test('INT-040: what reads a report serves pages and no job', () => {
  assert.deepEqual(files.filter(f => /\breportsOf\b/.test(text(f))).sort(), [`${INTEL}/answer-rows.ts`, `${INTEL}/answers.ts`]);
  assert.deepEqual(files.filter(f => /from '[^']*\/answers\.ts'/.test(text(f))), ['services/worker/src/routes/intelligence.ts']);
});
