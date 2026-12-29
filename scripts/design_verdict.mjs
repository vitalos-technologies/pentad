/**
 * Why the design check fails, line by line; empty when it passes. The pass mark holds for each screen by itself, so a
 * blank screen cannot hide behind the others. `screens` is how many the gate wants to see checked.
 */
export function designProblems(rows, minPct, screens = 1) {
  const problems = rows.filter(r => !(r.total > 0 && (100 * r.ok) / r.total >= minPct)).map(r => `${r.id}: ${r.ok} of ${r.total}, below ${minPct}%`);
  if (rows.length < screens) problems.push(`${rows.length} screen(s) checked; the gate needs ${screens}`);
  return problems;
}
