/** How many of a screen's texts may be away from their place: one. On 29 Dec 2026 no screen has more. This only tightens. */
const MISSES = 1;

/**
 * Why the design check fails, line by line; empty when it passes. The pass mark holds over all screens together, and no
 * screen by itself may miss more than one text, so a broken or blank screen cannot hide behind the others. `screens` is
 * how many the gate wants to see checked. A text with a figure in it that is nowhere on the screen (`gone`) always fails: a
 * wrong price is not a small miss. One that did not finish loading (`unfinished`, in seconds) says that once, and nothing of its texts.
 */
export function designProblems(all, minPct, screens = 1) {
  const rows = all.filter(r => r.unfinished === undefined);
  const late = all.filter(r => r.unfinished !== undefined).map(r => `${r.id}: the screen did not finish loading within ${r.unfinished} seconds`);
  const problems = rows.filter(r => !(r.total > 0 && r.total - r.ok <= MISSES)).map(r => `${r.id}: ${r.ok} of ${r.total}; a screen may miss ${MISSES}`);
  for (const r of rows) for (const text of (r.gone ?? []).filter(t => /\d/.test(t))) problems.push(`${r.id}: "${text}" is not there, and a figure may never be missing`);
  const ok = rows.reduce((n, r) => n + r.ok, 0), total = rows.reduce((n, r) => n + r.total, 0);
  if ((rows.length || !late.length) && !(total > 0 && (100 * ok) / total >= minPct)) problems.push(`${ok} of ${total} over all screens, below ${minPct}%`);
  if (all.length < screens) problems.push(`${all.length} screen(s) checked; the gate needs ${screens}`);
  return [...late, ...problems];
}
