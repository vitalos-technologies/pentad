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
  // What services/worker/src/run/record.ts writes of an evening's news. Only how many: the notes of these rows hold names. An evening whose news did not come has asked again;
  // one with neither ran before these rows were written, and nothing is known of its news here.
  const news = await query(`SELECT run_id AS run, step, SUM(items) AS n FROM job_runs WHERE ${mine} AND step IN ('news was read', 'news not read', 'news again') GROUP BY run_id, step`);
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
    const came = of(news).some(r => r.step === 'news was read'), waited = sum(of(news), r => r.step !== 'news again'), asked = came || of(news).some(r => r.step === 'news again'); // also a share whose ticker the provider refused: it waits too, and stands in the other row
    const [back] = of(older);
    return `${dayOf(id)}, the manager: ${given('ok') ? 'answered' : 'no usable answer'}, ${given('rejected')} answers refused whole, ${given('error')} calls failed; ${stand('buy')} buys, ${stand('hold')} holds and ${stand('sell')} sells stood; ${all.reduce((n, [, k]) => n + k, 0)} decisions dropped${all.length ? ` (${all.map(([why, n]) => `${why}: ${n}`).join('; ')})` : ''}; ${came ? `the news of ${waited} names did not come` : asked ? 'no news came, so nothing could be bought' : 'how its news came was not recorded yet'}; ${asked ? `older news: ${number(back?.pages)} pages came in ${number(back?.seconds)} seconds, ${number(back?.names)} names read for the first time` : 'older news was not read yet'}; ${sum(of(listedNames), () => true)} names on the evening's list`;
  });
}

/** From this evening on a story is stored with every name that was ever on the list (ADR-023), so only an evening before it can have left one out. */
export const KEPT_SINCE = '2027-01-02';
/** How many names of the list in force were on an evening's list, were off a later one before that day, and are back: their older stories may have lost them. One number, no name. */
export async function cameBack(query) {
  const [{ n }] = await query(`SELECT COUNT(DISTINCT m.symbol) AS n FROM universe_members m JOIN universe_members x ON x.symbol = m.symbol JOIN runs a ON a.universe_version = x.universe_version AND a.kind = 'daily'
    JOIN runs b ON b.kind = 'daily' AND b.account_id = a.account_id AND b.london_date > a.london_date AND b.london_date < '${KEPT_SINCE}'
    WHERE m.valid_to IS NULL AND NOT EXISTS (SELECT 1 FROM universe_members y WHERE y.universe_version = b.universe_version AND y.symbol = m.symbol)`);
  return `names on the list now that were off it on an evening before ${KEPT_SINCE} and on it before that: ${number(n)}`;
}

/** How a build of the list can have ended, by how its row begins (services/worker/src/run/workflow.ts). What comes after holds names and is not read on. */
export const ENDED = [['let in by hand: ', 'let in by hand'], ['not let in: ', 'not let in'], ['refused: ', 'refused, the one in force stays'], ['could not be built', 'could not be built, the one in force stays']];
/** When the last build of the list ended, and how, and since when the list in force is. A build has a row only once it has ended, so one that is still going on, or broke off, is not in it. */
export async function lastBuild(query) {
  const [last] = await query(`SELECT finished_at AS at, ok, CASE ${ENDED.map(([begins], k) => `WHEN note LIKE '${begins}%' THEN ${k} `).join('')}END AS how FROM job_runs WHERE step = 'universe' ORDER BY finished_at DESC LIMIT 1`);
  const [{ since, names }] = await query('SELECT MAX(valid_from) AS since, COUNT(*) AS names FROM universe_members WHERE valid_to IS NULL'), time = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)/.exec(last?.at ?? '');
  const how = ENDED[last?.how ?? -1]?.[1] ?? (last?.ok === 1 ? 'done' : 'not in force');
  return `the last build of the list that ended: ${time ? `${time[1]} ${time[2]} UTC, ${how}` : 'none'}; the list in force is of ${/^\d{4}-\d\d-\d\d$/.test(since ?? '') ? since : 'no day'}, ${number(names)} names`;
}
