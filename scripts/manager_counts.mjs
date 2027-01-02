// What the manager's answers came to on the evenings of the Phase 4 gate: counts alone, because the gate's log is public (ADR-013). No name, no day's figure, no word that isn't ours:
// a reason that is not on this list is counted as "another reason", and never printed.
//   used by scripts/gate_data.mjs dry-runs, which only reads
export const KNOWN = [
  'it names no check', 'it names a check twice', 'the reason is for a buy', 'the reason is for a hold', 'the reason is for a sell', "the reason does not fit this name's checks", 'the reason does not rest on the checks it names',
  'not on the shortlist', 'more than one decision for this name', 'already held', 'not eligible to buy', 'not a buy, hold or sell',
];
/** Rows that only a practice evening has: a proposal that can never become an order, or the practice report. A test holds it to the app's own. */
export const PRACTICE = "(EXISTS (SELECT 1 FROM proposals d WHERE d.run_id = e.run_id AND d.mode = 'dry') OR EXISTS (SELECT 1 FROM job_runs j WHERE j.run_id = e.run_id AND j.step = 'report' AND j.note LIKE 'report: reports/practice/%'))";
const ACTIONS = ['buy', 'hold', 'sell'], number = n => (Number.isSafeInteger(n) && n >= 0 ? n : 0), sum = (rows, by) => rows.filter(by).reduce((n, r) => n + number(r.n), 0);
/**
 * One line for each practice evening, oldest first, and none for any other: a sale, or a name "already held", would say in public that the real account
 * holds something. What a practice evening is stands in services/worker/src/routes/rows.ts. `ids` are runs of ours; an id holds the account's, so only the day at its end is said.
 */
export async function managerCounts(query, all) {
  const listed = of => of.map(id => `'${id.replaceAll("'", "''")}'`).join(', ');
  if (!all.length) return [];
  const practice = new Set((await query(`SELECT r.id AS run FROM runs r WHERE r.id IN (${listed(all)}) AND ${PRACTICE.replaceAll('e.run_id', 'r.id')}`)).map(r => r.run)), ids = all.filter(id => practice.has(id));
  if (!ids.length) return [];
  const mine = `run_id IN (${listed(ids)})`;
  // A held name without a decision is held by code: that is no decision of the manager.
  const calls = await query(`SELECT run_id AS run, action, COUNT(*) AS n FROM calls WHERE ${mine} AND COALESCE(note, '') <> 'no decision: held by default' GROUP BY run_id, action`);
  const dropped = await query(`SELECT run_id AS run, action, reason, COUNT(*) AS n FROM rejected_actions WHERE ${mine} GROUP BY run_id, action, reason`);
  const answers = await query(`SELECT run_id AS run, outcome, COUNT(*) AS n FROM agent_calls WHERE ${mine} AND agent = 'manager' GROUP BY run_id, outcome`);
  // What services/worker/src/run/record.ts writes of an evening's news. Only how many: the notes of these rows hold names.
  const news = await query(`SELECT run_id AS run, step, SUM(items) AS n FROM job_runs WHERE ${mine} AND step IN ('news was read', 'news not read') GROUP BY run_id, step`);
  // How long an evening took over news from before a name came to the list, and how much of it came: a name is read once, so most evenings have few. A call without an answer is in no note. The pages are taken out of the note in the database, so that no note comes here.
  const older = await query(`SELECT run_id AS run, SUM(CASE WHEN step <> 'older news was read' AND note LIKE 'pages: %' THEN CAST(substr(note, 8) AS INTEGER) ELSE 0 END) AS pages, SUM(CASE WHEN step = 'older news was read' THEN items ELSE 0 END) AS names,
    CAST(ROUND(86400 * (julianday(MAX(CASE WHEN step <> 'older news was read' THEN finished_at END)) - julianday(MIN(CASE WHEN step <> 'older news was read' THEN started_at END)))) AS INTEGER) AS seconds
    FROM job_runs WHERE ${mine} AND (step = 'older news was read' OR step GLOB 'older news [0-9]*' AND step NOT LIKE '%: dropped') GROUP BY run_id`);
  // The evening's own list, and not everything it looked at: that has the holdings too.
  const listedNames = await query(`SELECT r.id AS run, COUNT(DISTINCT m.symbol) AS n FROM runs r JOIN universe_members m ON m.universe_version = r.universe_version WHERE r.id IN (${listed(ids)}) GROUP BY r.id`);
  const dayOf = id => /-(\d{4}-\d\d-\d\d)$/.exec(id)?.[1] ?? 'an evening';
  return [...ids].sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : 1)).map(id => {
    const of = rows => rows.filter(r => r.run === id), stand = a => sum(of(calls), r => r.action === a), whys = new Map();
    for (const r of of(dropped)) { const why = `${ACTIONS.includes(r.action) ? r.action : 'another action'}: ${KNOWN.includes(r.reason) ? r.reason : 'another reason'}`; whys.set(why, (whys.get(why) ?? 0) + number(r.n)); }
    const all = [...whys].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1)), given = o => sum(of(answers), r => r.outcome === o);
    const came = of(news).some(r => r.step === 'news was read'), waited = sum(of(news), () => true); // also a share whose ticker the provider refused: it waits too, and stands in the other row
    const [back] = of(older);
    return `${dayOf(id)}, the manager: ${given('ok') ? 'answered' : 'no usable answer'}, ${given('rejected')} answers refused whole, ${given('error')} calls failed; ${stand('buy')} buys, ${stand('hold')} holds and ${stand('sell')} sells stood; ${all.reduce((n, [, k]) => n + k, 0)} decisions dropped${all.length ? ` (${all.map(([why, n]) => `${why}: ${n}`).join('; ')})` : ''}; ${came ? `the news of ${waited} names did not come` : 'no news came, so nothing could be bought'}; older news: ${number(back?.pages)} pages came in ${number(back?.seconds)} seconds, ${number(back?.names)} names read for the first time; ${sum(of(listedNames), () => true)} names on the evening's list`;
  });
}
