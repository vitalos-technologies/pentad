#!/usr/bin/env node
// Gate (Phase 13, INT-001): every source of the Intelligence Engine that is on has answered in production on each of the last seven days. Until
// then it is red and tells how each source stands, so that one that has gone quiet is seen from outside as well.
//   node scripts/gate_intel_live.mjs
// Counts for each source and nothing else: this log is public (ADR-013), and which names are on the list is the Owner's. So the reason a try failed
// stays in the database, but for the offices of the economy: no name of a company can be in theirs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNames } from '../packages/core/src/intel/names.ts';
import { Stop, client, namesFor, run } from './cloudflare/lib.mjs';
import { reader } from './gate_data.mjs';

const config = name => JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../config', name), 'utf8')), { on } = config('intelligence.json');
/** Those that are asked over the network, by the switch that has them on. FRED is not asked again: the engine takes its days from the evening run. */
export const SOURCES = { gdelt: ['gdelt'], sec: ['sec'], macro: ['fear_greed', 'treasury', 'fed', 'bls', 'bea'] };
const WANTED = 7, DAY_MS = 86_400_000;
const dayOf = ms => new Date(ms).toISOString().slice(0, 10);

/** What stands in the way, and what there is to tell of the last two days and of all that is kept. Days are UTC's. */
export async function intelLive(query, now = Date.now(), switched = on) {
  const sources = Object.entries(SOURCES).filter(([key]) => switched[key]).flatMap(([, names]) => names), today = dayOf(now), yesterday = dayOf(now - DAY_MS);
  if (!sources.length) return { problem: 'every source is switched off', told: [] };
  const rows = await query(`SELECT source, substr(finished_at, 1, 10) AS day, COUNT(*) AS tries, SUM(ok) AS well, SUM(kept) AS kept, MAX(CASE WHEN ok = 1 THEN finished_at END) AS newest FROM intel_fetches WHERE finished_at >= '${dayOf(now - WANTED * DAY_MS)}' GROUP BY source, day`);
  const why = new Map((await query(`SELECT source, note, MAX(finished_at) AS at FROM intel_fetches WHERE ok = 0 AND finished_at >= '${yesterday}' AND source IN (${SOURCES.macro.map(s => `'${s}'`).join(', ')}) GROUP BY source`)).map(r => [r.source, r]));
  const well = (source, day) => (rows.find(r => r.source === source && r.day === day)?.well ?? 0) > 0;
  const told = sources.map(source => {
    const late = rows.filter(r => r.source === source && r.day >= yesterday), sum = key => late.reduce((n, r) => n + r[key], 0), newest = rows.filter(r => r.source === source && r.newest).map(r => r.newest).sort().at(-1);
    return `${source}: ${sum('well')} of ${sum('tries')} tries answered since yesterday, ${sum('kept')} rows kept, ${newest ? `the last answer ${Math.round((now - Date.parse(newest)) / 60_000)} minutes ago` : 'no answer yet'}${why.has(source) && !(newest > why.get(source).at) ? `; the last try failed: ${String(why.get(source).note).slice(0, 160)}` : ''}`;
  });
  const [all] = await query("SELECT (SELECT COUNT(*) FROM intel_articles) AS stories, (SELECT COUNT(*) FROM intel_mentions WHERE state = 'counts') AS matches, (SELECT COUNT(*) FROM intel_mentions WHERE state = 'aside') AS aside, (SELECT COUNT(*) FROM intel_insiders) AS insiders, (SELECT COUNT(*) FROM intel_events) AS events, (SELECT COUNT(*) FROM intel_macro) AS macro");
  told.push(`kept in all: ${all.stories} stories with ${all.matches} matches that count and ${all.aside} set aside, ${all.insiders} insider trades, ${all.events} company events, ${all.macro} figures and days of the economy`);
  const newest = (reading, and) => `(SELECT COUNT(*) FROM intel_readings r WHERE r.reading = '${reading}' AND r.subject NOT LIKE 'sector:%' AND r.subject NOT IN ('market', 'crypto') AND r.as_of = (SELECT MAX(n.as_of) FROM intel_readings n WHERE n.subject = r.subject AND n.reading = r.reading) AND ${and})`;
  const open = kind => `(SELECT COUNT(*) FROM intel_findings WHERE kind = '${kind}' AND closed_at IS NULL)`;
  const [scores] = await query(`SELECT ${newest('overall', '1')} AS names, ${newest('overall', 'r.value IS NOT NULL')} AS scored, ${newest('news', 'r.value IS NOT NULL')} AS news, ${open('risk')} AS risks, ${open('opportunity')} AS chances, (SELECT MAX(finished_at) FROM intel_fetches WHERE source = 'readings' AND ok = 1) AS at`);
  told.push(scores.at ? `scores: ${scores.scored} of ${scores.names} names have one and the others say that they have none, ${scores.news} have one for their news, ${scores.risks} risks and ${scores.chances} opportunities are open, worked out ${Math.round((now - Date.parse(scores.at)) / 60_000)} minutes ago` : 'scores: none yet');
  // Today is not over, so the row ends yesterday.
  const due = Array.from({ length: WANTED }, (_, k) => dayOf(now - (k + 1) * DAY_MS)), end = due.findIndex(day => sources.some(s => !well(s, day)));
  const quiet = sources.filter(s => !well(s, today) && !well(s, yesterday));
  return { problem: end < 0 ? null : `waiting: ${end} of ${WANTED} days in a row on which every source answered; on ${due[end]} there was nothing from ${sources.filter(s => !well(s, due[end])).join(', ')}${quiet.length ? `. Quiet since yesterday: ${quiet.join(', ')}` : ''}`, told };
}

/** How many of the list aren't the company that config/entities.json describes under their symbol: no story counts for one of those until somebody puts it right (INT-020). */
export async function listFits(query, entities = config('entities.json')) {
  const members = await query('SELECT symbol, name FROM universe_members WHERE valid_to IS NULL'), aside = checkNames(members, entities).length;
  return `the list: ${aside} of ${members.length} names don't fit what we wrote about them${aside ? ', so no story counts for those' : ''}`;
}

/** What the alerts would have told by day while they are only counted (INT-064): how many, of which kinds and levels, and on how little the least of them rested. Of names nothing. */
export async function alertsCounted(query, now = Date.now()) {
  const rows = await query(`SELECT substr(finished_at, 1, 10) AS day, note FROM intel_fetches WHERE source = 'alerts_counted' AND ok = 1 AND finished_at >= '${dayOf(now - WANTED * DAY_MS)}' ORDER BY finished_at`);
  if (!rows.length) return ['alerts: not counted yet'];
  const by = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map()), tally = list => [...by(list, x => x)].map(([x, all]) => [all.length, x]).sort(([a, x], [b, y]) => b - a || (x < y ? -1 : 1)).map(x => x.join(' ')).join(', ');
  return [...by(rows, r => r.day)].map(([day, hours]) => {
    const all = hours.flatMap(r => (r.note ?? '').split('\n').filter(Boolean)).map(line => { const [topic, level, phone, sites, filings, trades] = line.split('|'); return { kind: topic.split(':')[0], level, phone: phone === '1', sites, other: Number(filings) + Number(trades) > 0 }; });
    const onNews = all.filter(a => a.sites !== undefined), sites = onNews.filter(a => !a.other).map(a => Number(a.sites));
    return `alerts on ${day}, looked ${hours.length} times and sent to nobody: ${all.length} would have been told${all.length ? `, ${all.filter(a => a.phone).length} of them to the phone; ${tally(all.map(a => a.kind))}; ${tally(all.map(a => a.level))}; ${onNews.length} rest on news${sites.length ? `, and without a filing or a trade on at least ${Math.min(...sites)} known sites` : ''}` : ''}`;
  });
}

/** One day of news from both sides, up to the last time the evening run read its own: of how many names there is enough to count. Of names only how many, and not for the log as it is: `sealed`. */
export async function oneDayOfNews(query) {
  const [{ at }] = await query("SELECT MAX(fetched_at) AS at FROM news_items WHERE provider = 'alpaca'");
  if (!at) return 'one day of news: none from the evening run yet';
  const from = new Date(Date.parse(at) - DAY_MS).toISOString(), listed = 'symbol IN (SELECT symbol FROM universe_members WHERE valid_to IS NULL)';
  const alpaca = await query(`SELECT s.symbol, COUNT(DISTINCT i.provider_id) AS n FROM news_items i JOIN news_symbols s ON s.news_id = i.id WHERE i.provider = 'alpaca' AND i.kind = 'news' AND i.published_at > '${from}' AND i.published_at <= '${at}' AND s.${listed} GROUP BY s.symbol`);
  const gdelt = await query(`SELECT m.symbol, COUNT(DISTINCT a.title_key) AS n FROM intel_mentions m JOIN intel_articles a ON a.id = m.article_id WHERE m.state = 'counts' AND m.seen_at > '${from}' AND m.seen_at <= '${at}' AND m.${listed} GROUP BY m.symbol`);
  const [whole] = await query(`SELECT COUNT(*) AS stories, COALESCE(SUM(names > 3), 0) AS wide FROM (SELECT i.provider_id, COUNT(DISTINCT s.symbol) AS names FROM news_items i JOIN news_symbols s ON s.news_id = i.id WHERE i.provider = 'alpaca' AND i.kind = 'news' AND i.published_at > '${from}' AND i.published_at <= '${at}' GROUP BY i.provider_id)`);
  const many = (rows, least) => rows.filter(r => r.n >= least).length, said = rows => `${many(rows, 1)} names with a story, ${many(rows, 3)} with three, ${many(rows, 5)} with five`, enough = new Set(gdelt.filter(r => r.n >= 5).map(r => r.symbol));
  return `one day of news until ${at.slice(0, 16)}: Alpaca has ${said(alpaca)}, from ${whole.stories} stories of which ${whole.wide} are about more than three names; GDELT has ${said(gdelt)}; ${alpaca.filter(r => r.n >= 5 && !enough.has(r.symbol)).length} names have five at Alpaca alone`;
}

/**
 * The log is public, and how much one provider has is nobody's business there (ADR-013): the line is encrypted for the holder of one certificate, and
 * always the same length. To read it, where the key is: base64 -d | openssl cms -decrypt -binary -inform DER -recip <your certificate> -inkey <your key>
 */
export function sealed(line, certificate = path.join(path.dirname(fileURLToPath(import.meta.url)), '../.github/live-run-2.pem')) {
  const { status, stdout } = spawnSync('openssl', ['cms', '-encrypt', '-binary', '-aes-256-cbc', '-outform', 'DER', '-recip', certificate], { input: line.padEnd(800), stdio: ['pipe', 'pipe', 'ignore'] });
  return status === 0 && stdout.length > 0 ? `one day of news: counted, encrypted here: ${stdout.toString('base64')}` : 'one day of news: counted, and not shown, because it could not be encrypted';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run(async () => {
  const cf = client(), { database } = namesFor('production'), found = (await cf.list('d1/database')).find(d => d.name === database);
  if (!found) throw new Stop(`there is no database called ${database}`);
  const query = reader(cf, found.uuid), { problem, told } = await intelLive(query);
  for (const line of [...told, await listFits(query), sealed(await oneDayOfNews(query)), ...await alertsCounted(query)]) console.log(line);
  if (problem) throw new Stop(problem);
  console.log(`every source answered on each of the last ${WANTED} days`);
});
