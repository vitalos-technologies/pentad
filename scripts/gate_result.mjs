#!/usr/bin/env node
// The one check a merge needs. Green only when every job this change needs ended in success.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOBS, browserParts } from './lanes.mjs';

/** Why this run is not green, or an empty list. `needs` is what Actions reports for the jobs before this one. */
export function redReasons(needs, draft) {
  if (draft) return ['the pull request is a draft, so nothing was tested'];
  if (needs.lanes?.result !== 'success') return ['the lanes were not chosen'];
  let wanted;
  try { wanted = JSON.parse(needs.lanes.outputs.jobs); } catch { return ['the lanes cannot be read']; }
  if (!Array.isArray(wanted) || !wanted.includes('quick') || wanted.some(j => !JOBS.includes(j))) return ['the lanes make no sense'];
  // With a part too few every machine could be green and some tests have run on none, so the list is worked out here once more.
  if (wanted.includes('browser') && needs.lanes.outputs.browser_parts !== JSON.stringify(browserParts(wanted))) return ['the parts of the browser tests are not those that this run needs'];
  const reasons = [];
  for (const j of JOBS) {
    const result = needs[j]?.result ?? 'missing';
    if (wanted.includes(j) ? result !== 'success' : !['success', 'skipped'].includes(result)) reasons.push(`${j}: ${result}`);
  }
  return reasons;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const reasons = redReasons(JSON.parse(process.env.NEEDS), process.env.DRAFT === 'true');
  if (reasons.length) { console.error(`not green: ${reasons.join('; ')}`); process.exit(1); }
  console.log('every job this change needs has passed');
}
