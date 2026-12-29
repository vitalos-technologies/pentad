/** How many of a screen's texts may be away from their place: one. On 29 Dec 2026 no screen has more. This only tightens. */
const MISSES = 1;

/**
 * Why the design check fails, line by line; empty when it passes. The pass mark holds over all screens together, and no
 * screen by itself may miss more than one text, so a broken or blank screen cannot hide behind the others. `screens` is
 * how many the gate wants to see checked.
 */
export function designProblems(rows, minPct, screens = 1) {
  const problems = rows.filter(r => !(r.total > 0 && r.total - r.ok <= MISSES)).map(r => `${r.id}: ${r.ok} of ${r.total}; a screen may miss ${MISSES}`);
  const ok = rows.reduce((n, r) => n + r.ok, 0), total = rows.reduce((n, r) => n + r.total, 0);
  if (!(total > 0 && (100 * ok) / total >= minPct)) problems.push(`${ok} of ${total} over all screens, below ${minPct}%`);
  if (rows.length < screens) problems.push(`${rows.length} screen(s) checked; the gate needs ${screens}`);
  return problems;
}
