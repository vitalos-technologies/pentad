// Screens 68 to 75 from stored rows (docs/36-intelligence.md section 8), one function a route. Nothing is worked out here that an hour's
// look didn't store, but for sums over what is shown. What isn't stored is null, with its reason where the screen says one, and never zero.
import settings from '../../../../config/intelligence.json';
import matching from '../../../../config/intel-matching.json';
import economic from '../../../../config/economic-events.json';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { changeBps } from '@pentad/core/discover';
import { countArticles } from '@pentad/core/intel/articles';
import type { Measures } from '@pentad/core/intel/shadow';
import { READING_WORDS, signed } from '@pentad/shared/intel-words';
import {
  READINGS,
  type AssetIntelligence, type FeedItem, type Finding, type IntelCrypto, type IntelFeed, type IntelFindings, type IntelReport, type IntelScorecard, type IntelSectors, type IntelSources, type Intelligence, type Reading, type ReadingName, type Report, type SectorRow,
} from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { holdingsOf, type Holdings } from '../routes/holdings.ts';
import { lastCloses } from '../routes/rows.ts';
import { london } from '../run/schedule.ts';
import { articlesAsOf, newsAskedAsOf } from '../storage/articles.ts';
import { barsAsOf, finalAt, type StoredBar } from '../storage/bars.ts';
import { named, shownNames, type ShownName } from '../storage/names.ts';
import { economyOf } from '../storage/read-calendar.ts';
import { DAY, HOUR, back, cursorOf, eventsOf, evidenceOf, feedOf, insidersOf, macroBetween, openFindings, readingsAt, reportsOf, rowsOf, valuesAt, type Mood } from './answer-rows.ts';
import { DAYS_AGO, ROLE, link, macroValue, readingItem, stamp, subjectWords, symbolOf, type EventRow, type FindingRow, type InsiderRow, type MacroRow, type ReadingRow, type RiskLevel } from './answer-words.ts';
import { linksOf } from './links.ts';
import { misfitsOf } from './matcher.ts';
import { readingsJudged, shadowScore, type Score } from './store-shadow.ts';
import { SOURCES, creditsOf, looked, nameOfSource, sourceRows, statesOf } from './source-states.ts';

/** The settings of the alerts, for the same routes. */
export { readAlerts, saveAlerts } from './alerts.ts';

type E = Pick<Env, 'DB' | 'TRADING_MODE'>;
const FEED = 40, FIRST_FEED = 12, SHOWN = 5;
const newest = (now: string): [string, string] => [now, '~'];
/** The page's frame, with the credit of every source whose figures are in it. */
const frame = (env: E, now: string, sources: Iterable<string>): { as_of: string; mode: Env['TRADING_MODE']; sample: false; credits: { text: string; url: string }[] } => ({ as_of: now, mode: env.TRADING_MODE, sample: false, credits: creditsOf(sources) });
const median = (all: readonly number[]): number | null => { if (!all.length) return null; const s = [...all].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k]! : (s[k - 1]! + s[k]!) / 2; };
const grouped = <T>(all: readonly T[], keyOf: (one: T) => string | null): Map<string, T[]> => { const by = new Map<string, T[]>(); for (const one of all) { const key = keyOf(one); if (key !== null) { const group = by.get(key); if (group) group.push(one); else by.set(key, [one]); } } return by; };

// ---- names ----
interface World { names: Map<string, ShownName>; covered: ShownName[]; holdings: Holdings | null; held: Set<string> }
async function worldOf(env: E, account: string | null): Promise<World> {
  const [names, holdings] = await Promise.all([shownNames(env.DB), holdingsOf(env.DB, null, account ?? '')]);
  return { names, covered: [...names.values()].filter(n => n.current), holdings, held: new Set(holdings?.held.map(h => h.symbol)) };
}
const sectorsIn = (w: World): Map<string, ShownName[]> => grouped(w.covered, n => (n.crypto ? null : n.sector));

// ---- readings ----
/** Freshness as it was stored, or older: evidence doesn't grow younger while nothing new is written. */
const FRESHNESS = ['live', 'recent', 'ageing', 'stale'] as const;
function freshnessNow(r: Pick<ReadingRow, 'freshness' | 'at'>, now: string): Reading['freshness'] {
  if (r.freshness === 'unavailable') return r.freshness;
  const hours = (Date.parse(now) - Date.parse(r.at)) / HOUR, { live, recent, ageing } = settings.freshness_hours;
  return FRESHNESS[Math.max(FRESHNESS.indexOf(r.freshness), hours < live ? 0 : hours < recent ? 1 : hours < ageing ? 2 : 3)]!;
}
const readingOf = (r: ReadingRow, now: string): Reading => ({ reading: r.reading, value: r.value, level: r.level, direction: r.direction, freshness: freshnessNow(r, now), why: r.why, at: stamp(r.at), parts: JSON.parse(r.parts) as Reading['parts'] });
const NOT_YET = 'Nothing has been worked out yet.';
const noReading = (reading: ReadingName): Reading => ({ reading, value: null, level: null, direction: null, freshness: 'unavailable', why: NOT_YET, at: null, parts: [] });
/** In the order of the screen. A subject without any row still has its overall reading, which says that there is none. */
const inOrder = (rows: readonly ReadingRow[], now: string): Reading[] => { const all = READINGS.flatMap(k => rows.filter(r => r.reading === k).map(r => readingOf(r, now))); return all.length ? all : [noReading('overall')]; };
/** Which sources stand behind a value. */
const FROM: Partial<Record<ReadingName, string[]>> = { news: ['gdelt'], momentum: ['gdelt'], sector: ['gdelt'], overall: ['gdelt'], insiders: ['sec'], events: ['sec'] };
const behind = (all: readonly Pick<Reading, 'reading' | 'value'>[]): string[] => all.flatMap(r => (r.value === null ? [] : FROM[r.reading] ?? []));

// ---- reports ----
const LISTS = ['summary', 'changed', 'matters', 'bull', 'bear', 'risks', 'ahead', 'reaction', 'against', 'portfolio', 'watch', 'gaps'] as const;
interface ReportRow { id: string; subject: string; at: string; body: string; dropped: number }
function reportOf(row: ReportRow | undefined): Report | null {
  if (!row) return null;
  const body = JSON.parse(row.body) as Partial<Report>;
  const lists = LISTS.map(k => [k, (body[k] ?? []).map(({ kind, text, items }) => ({ kind, text, items: items.map(i => ({ label: i.label, source: i.source, url: i.url === null ? null : link(i.url) })) }))]);
  return { at: stamp(row.at), dropped: row.dropped, ...Object.fromEntries(lists) as Pick<Report, (typeof LISTS)[number]> };
}
const firstLine = (row: ReportRow): string => (JSON.parse(row.body) as Partial<Report>).summary?.[0]?.text ?? 'No summary was kept.';

// ---- risks and opportunities ----
const LEVELS: readonly string[] = ['low', 'moderate', 'elevated', 'high', 'critical'];
interface Body { changed?: string; matters?: string; triggers?: string[]; evidence?: { kind: string; id: string }[]; against?: string[]; ahead?: string[]; risks?: string[]; ends?: string }
const touches = (w: World, subject: string): ShownName[] => { const symbol = symbolOf(subject); return symbol !== null ? [w.names.get(symbol)].filter(n => n !== undefined) : w.covered.filter(n => (subject === 'market' ? true : subject === 'crypto' ? n.crypto : `sector:${n.sector ?? ''}` === subject)); };
/** What the Owner holds first, then the gravest. */
async function findingsOf(db: D1Database, w: World, rows: readonly FindingRow[]): Promise<{ all: Finding[]; sources: string[] }> {
  const read = rows.map(r => ({ r, body: JSON.parse(r.body) as Body })), { items, sources } = await evidenceOf(db, read.flatMap(({ body }) => body.evidence ?? []));
  const all = read.map(({ r, body }): Finding => {
    const symbol = symbolOf(r.subject), lines = (body.evidence ?? []).flatMap(e => items.get(`${e.kind}:${e.id}`) ?? []);
    return {
      id: r.id, kind: r.kind, symbol, sub: symbol === null ? subjectWords(r.subject) : named(w.names, symbol).sub, held: touches(w, r.subject).some(n => w.held.has(n.symbol)), level: LEVELS.includes(r.level) ? r.level as RiskLevel : null, strength: r.strength,
      changed: body.changed ?? '', matters: body.matters ?? '', triggers: body.triggers ?? [], evidence: [...new Map(lines.map(l => [l.id, l])).values()], against: body.against ?? [], ahead: body.ahead ?? [], risks: body.risks ?? [], ends: body.ends ?? '', opened_at: stamp(r.at), changed_at: stamp(r.changedAt),
    };
  });
  return { all: all.sort(gravest), sources };
}
const gravest = (a: Finding, b: Finding): number => Number(b.held) - Number(a.held) || LEVELS.indexOf(b.level ?? '') - LEVELS.indexOf(a.level ?? '') || b.strength - a.strength || (a.opened_at < b.opened_at ? 1 : -1);
const lookedAt = (result: D1Result | undefined): string | null => { const at = rowsOf<{ at: string | null }>(result)[0]?.at ?? null; return at === null ? null : stamp(at); };
const ofKind = (all: readonly Finding[], kind: Finding['kind']): Finding[] => all.filter(f => f.kind === kind);
/** The same order over the rows, so that only those that are shown are looked up. */
const firstRows = (w: World, rows: readonly FindingRow[], kind: FindingRow['kind'], most: number): FindingRow[] =>
  rows.filter(r => r.kind === kind).map(r => ({ r, held: touches(w, r.subject).some(n => w.held.has(n.symbol)) })).sort((a, b) => Number(b.held) - Number(a.held) || LEVELS.indexOf(b.r.level) - LEVELS.indexOf(a.r.level) || b.r.strength - a.r.strength || (a.r.at < b.r.at ? 1 : -1)).slice(0, most).map(x => x.r);

// ---- sectors ----
interface SectorFacts { readings: readonly ReadingRow[]; overall: ReadonlyMap<string, ReadingRow>; moves: ReadonlyMap<string, { changeBps: number | null }>; stories: ReadonlyMap<string, number>; findings: readonly FindingRow[] }
/** Strongest reading first; those without one come last, by name. `performance_bps`: the middle move of its names in the last session. */
function sectorRowsOf(w: World, f: SectorFacts): SectorRow[] {
  return [...sectorsIn(w)].map(([sector, members]): SectorRow => {
    const own = f.readings.find(r => r.subject === `sector:${sector}`), symbols = new Set(members.map(m => m.symbol));
    const moved = members.flatMap(m => { const move = f.moves.get(m.symbol)?.changeBps; return move == null ? [] : [{ symbol: m.symbol, move }]; }).sort((a, b) => b.move - a.move || (a.symbol < b.symbol ? -1 : 1)), middle = median(moved.map(m => m.move));
    return {
      sector, value: own?.value ?? null, direction: own?.direction ?? null, members: members.length, covered: members.filter(m => (f.overall.get(m.symbol)?.value ?? null) !== null).length, performance_bps: middle === null ? null : Math.round(middle),
      stories_24h: members.reduce((n, m) => n + (f.stories.get(m.symbol) ?? 0), 0), leaders: moved.filter(m => m.move > 0).slice(0, 3).map(m => m.symbol), laggards: moved.filter(m => m.move < 0).slice(-3).reverse().map(m => m.symbol),
      risks: f.findings.filter(r => r.kind === 'risk' && (r.subject === `sector:${sector}` || symbols.has(r.subject))).length,
    };
  }).sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || (a.sector < b.sector ? -1 : 1));
}
const storiesSince = (db: D1Database, from: string, now: string): D1PreparedStatement => db.prepare('SELECT symbol, COUNT(*) AS n FROM intel_stories WHERE last_seen BETWEEN ? AND ? GROUP BY symbol').bind(from, now);
const countsOf = (result: D1Result | undefined): Map<string, number> => new Map(rowsOf<{ symbol: string; n: number }>(result).map(r => [r.symbol, r.n]));
const bySubject = <T extends { subject: string }>(rows: readonly T[]): Map<string, T> => new Map(rows.map(r => [r.subject, r]));

// ---- the days ahead ----
const WEEK = 7 * DAY;
const PAGE = new Map([...economic.releases.map(r => [r.key, `https://fred.stlouisfed.org/release?rid=${r.fred_release_id}`] as const), ...economic.fixed.map(f => [f.key, f.source] as const)]);
/** The engine's own days, and beside them those of the calendar that it doesn't have. `exposed`: the newest `macro` readings, whose evidence says what each name's sector depends on. */
async function aheadOf(db: D1Database, w: World, rows: readonly MacroRow[], exposed: readonly ReadingRow[], now: string): Promise<{ days: Intelligence['ahead']; sources: string[] }> {
  const on = new Map<string, Set<string>>();
  for (const r of exposed) for (const e of JSON.parse(r.evidence) as { kind: string; id: string }[]) if (e.kind === 'macro') on.set(e.id, (on.get(e.id) ?? new Set()).add(r.subject.startsWith('sector:') ? r.subject.slice(7) : w.names.get(r.subject)?.sector ?? r.subject));
  const own = rows.map(m => ({ id: m.id, title: m.title, at: stamp(m.at), state: m.state === 'out' ? 'out' as const : 'due' as const, value: m.state === 'out' ? macroValue(m.value, m.unit) : null, before: m.before === null ? null : macroValue(...JSON.parse(m.before) as [string | null, string | null]), source: nameOfSource(m.source), url: link(m.url) ?? SOURCES.find(s => s.id === m.source)?.url ?? 'https://www.usa.gov', touches: [...on.get(m.id) ?? []].sort() }));
  const known = new Set(rows.flatMap(m => [`${m.series} ${m.at.slice(0, 10)}`, `${m.title} ${m.at.slice(0, 10)}`]));
  const calendar = (await economyOf(db, now.slice(0, 10), new Date(Date.parse(now) + WEEK).toISOString().slice(0, 10), now)).filter(e => { const key = e.id.split(':')[1]!, day = (e.at ?? e.date).slice(0, 10); return (e.at ?? `${e.date}T23:59:59.999Z`) >= now && !known.has(`${key} ${day}`) && !known.has(`${e.title} ${day}`); });
  const days = [...own, ...calendar.map(e => ({ id: e.id, title: e.title, at: e.at ?? stamp(e.date), state: 'due' as const, value: null, before: null, source: e.fred ? 'FRED' : 'Federal Reserve', url: PAGE.get(e.id.split(':')[1]!) ?? 'https://fred.stlouisfed.org', touches: [] }))];
  return { days: days.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1)), sources: [...rows.map(m => m.source), ...(calendar.some(e => e.fred) ? ['fred'] : [])] };
}

/** 68. */
export async function readIntelligence(env: E, account: string | null, now = new Date().toISOString()): Promise<Intelligence> {
  const db = env.DB, w = await worldOf(env, account), all = w.covered.map(n => n.symbol), sectors = [...sectorsIn(w).keys()], shares = w.covered.filter(n => !n.crypto).map(n => n.symbol);
  const [batch, moves, feed] = await Promise.all([
    db.batch([
      sourceRows(db, now), readingsAt(db, ['market'], READINGS, now), readingsAt(db, all, ['overall'], now), valuesAt(db, all, ['overall'], back(now, settings.direction.days * DAY)), readingsAt(db, sectors.map(s => `sector:${s}`), ['sector'], now),
      storiesSince(db, back(now, DAY), now), openFindings(db), macroBetween(db, back(now, DAY), now, new Date(Date.parse(now) + WEEK).toISOString()), reportsOf(db, 'market', 1), readingsAt(db, [...all, ...sectors.map(s => `sector:${s}`)], ['macro'], now), looked(db, now),
    ]),
    lastCloses(db, shares, now), feedOf(db, { symbols: null, from: '', before: newest(now), limit: FIRST_FEED }),
  ]);
  const [sources, market, overallRows, beforeRows, sectorRows, stories, openRows, macro, reports, exposed, look] = batch;
  const states = statesOf(rowsOf(sources), now), overall = bySubject(rowsOf<ReadingRow>(overallRows)), before = bySubject(rowsOf<{ subject: string; value: number | null }>(beforeRows)), counts = countsOf(stories), open = rowsOf<FindingRow>(openRows);
  const [{ all: findings, sources: proof }, ahead] = await Promise.all([findingsOf(db, w, [...firstRows(w, open, 'risk', SHOWN), ...firstRows(w, open, 'opportunity', SHOWN)]), aheadOf(db, w, rowsOf<MacroRow>(macro), rowsOf<ReadingRow>(exposed), now)]);
  const moved = w.covered.flatMap(n => { const r = overall.get(n.symbol), was = before.get(n.symbol)?.value ?? null; return r?.value == null || was === null || Math.abs(r.value - was) < settings.direction.moved_by ? [] : [{ n, r, was, by: Math.abs(r.value - was), held: w.held.has(n.symbol) }]; })
    .sort((a, b) => Number(b.held) - Number(a.held) || b.by - a.by || (a.n.symbol < b.n.symbol ? -1 : 1)).slice(0, SHOWN);
  const own = states.filter(s => s.state !== 'evening'), readings = inOrder(rowsOf<ReadingRow>(market), now), covered = [...overall.values()].filter(r => r.value !== null).length;
  return {
    ...frame(env, now, [...feed.sources, ...proof, ...ahead.sources, ...behind([...readings, ...overall.values()]), ...(counts.size ? ['gdelt'] : [])]),
    state: { sources_ok: own.filter(s => s.state === 'ok').length, sources: own.length, sources_off: own.filter(s => s.state === 'off').length, looked_at: lookedAt(look), last_at: own.reduce<string | null>((last, s) => (s.lastOkAt !== null && (last === null || s.lastOkAt > last) ? s.lastOkAt : last), null), covered, names: w.covered.length, stories_24h: [...counts.values()].reduce((a, b) => a + b, 0) },
    market: readings, brief: reportOf(rowsOf<ReportRow>(reports)[0]),
    moved: moved.map(({ n, r, was, held }) => ({ ...named(w.names, n.symbol), held, overall: r.value, direction: r.direction, line: `${READING_WORDS.overall} ${signed(r.value!)}, was ${signed(was)} ${DAYS_AGO}` })),
    risks: ofKind(findings, 'risk'), opportunities: ofKind(findings, 'opportunity'), sectors: sectorRowsOf(w, { readings: rowsOf<ReadingRow>(sectorRows), overall, moves, stories: counts, findings: open }), ahead: ahead.days, feed: feed.items, next: feed.next,
  };
}

/** Further down 68. Null when `before` isn't the end of a page. */
export async function readFeed(env: E, _account: string | null, { before }: { before?: string | undefined } = {}, now = new Date().toISOString()): Promise<IntelFeed | null> {
  const cursor = before === undefined ? newest(now) : cursorOf(before);
  if (!cursor) return null;
  const { items, next, sources } = await feedOf(env.DB, { symbols: null, from: '', before: cursor[0] > now ? newest(now) : cursor, limit: FEED });
  return { ...frame(env, now, sources), items, next };
}

// ---- one name ----
const HISTORY = 90;
const KNOWN_FILES = 0.8 * 96;
interface DayValue { reading: 'overall' | 'news'; day: string; value: number | null }
interface DayCount { day: string; stories: number; files: number }
/** One point a UTC day, from the first that has anything. A reading stands until another is stored; what is usual is the middle of the 30 days before, once ten of them were read whole (docs/36 section 4). */
function historyOf(values: readonly DayValue[], counts: readonly DayCount[], now: string): AssetIntelligence['history'] {
  const days = Array.from({ length: HISTORY }, (_, k) => back(now, (HISTORY - 1 - k) * DAY).slice(0, 10)), count = new Map(counts.map(c => [c.day, c])), at = new Map(values.map(v => [`${v.reading} ${v.day}`, v.value]));
  const stands: Record<DayValue['reading'], number | null> = { overall: null, news: null };
  for (const v of values) if (v.day < days[0]!) stands[v.reading] = v.value;
  const { baseline_days, min_days } = settings.momentum;
  const points = days.map(day => {
    for (const k of ['overall', 'news'] as const) { const said = at.get(`${k} ${day}`); if (said !== undefined) stands[k] = said; }
    const known = Array.from({ length: baseline_days }, (_, k) => count.get(new Date(Date.parse(day) - (k + 1) * DAY).toISOString().slice(0, 10))).filter(c => c !== undefined && c.files >= KNOWN_FILES);
    return { day, ...stands, stories: count.get(day)?.stories ?? null, usual: known.length < min_days ? null : median(known.map(c => c!.stories)) };
  });
  const first = points.findIndex(p => p.overall !== null || p.news !== null || p.stories !== null);
  return first === -1 ? [] : points.slice(first);
}

/** Each person's lines of one form, by kind, as one trade. The share of what was held is only said when the lines follow from each other. */
function timelineOf(rows: readonly InsiderRow[]): AssetIntelligence['insiders'] {
  return [...grouped(rows, r => `${r.accession} ${r.personKey} ${r.kind} ${r.planned ?? ''}`).values()].map(lines => {
    const r = lines[0]!, qty = lines.reduce((sum, l) => sum + parseDecimal(l.qty), 0n), sold = r.kind === 'sale';
    const steps = lines.every(l => l.heldAfter !== null) && (sold || r.kind === 'buy') ? lines.map(l => ({ qty: parseDecimal(l.qty), after: parseDecimal(l.heldAfter!) })).sort((a, b) => Number(sold ? b.after - a.after : a.after - b.after)) : [];
    const whole = steps.every((s, k) => k === 0 || s.after === steps[k - 1]!.after + (sold ? -s.qty : s.qty)), end = steps.at(-1)?.after, held = !whole || end === undefined ? null : sold ? end + qty : end - qty;
    return {
      id: r.id, role: ROLE[r.role] ?? ROLE.other!, person: r.person, kind: r.kind, planned: r.planned === null ? null : r.planned === 1, qty: lines.length === 1 ? r.qty : formatDecimal(qty), value_cents: lines.some(l => l.cents === null) ? null : lines.reduce((sum, l) => sum + l.cents!, 0),
      share_of_held_bps: held === null || held <= 0n ? null : Number((qty * 10_000n + held / 2n) / held), traded_on: r.tradedOn.slice(0, 10), filed_at: stamp(r.at), url: link(r.url) ?? 'https://www.sec.gov/edgar',
    };
  }).slice(0, FEED);
}

const closedAt = new Map<string, string>();
/** From when a day's close is known. Kept, because New York's clock is slow to ask. */
const closeOf = (b: StoredBar): string => { const key = `${b.sessionDate} ${b.source === 'alpaca_us' ? 'coin' : 'share'}`; let at = closedAt.get(key); if (!at) { if (closedAt.size > 2000) closedAt.clear(); at = finalAt(b); closedAt.set(key, at); } return at; };
const finalBars = (bars: readonly StoredBar[]): Map<string, StoredBar[]> => grouped(bars.filter(b => b.fetchedAt >= closeOf(b)), b => b.symbol);
/** From the last close before a moment to the first one after it: how the market took it. Null until there is one. */
function moveAcross(bars: readonly StoredBar[], at: string): { bps: number; from: string; to: string } | null {
  const k = bars.findIndex(b => closeOf(b) > at), was = bars[k - 1], then = bars[k], bps = was && then ? changeBps(parseDecimal(then.close), parseDecimal(was.close)) : null;
  return bps === null ? null : { bps: Number(bps), from: was!.sessionDate, to: then!.sessionDate };
}

/** 69. Null for a name Pentad never covered. */
export async function readAsset(env: E, account: string | null, { symbol }: { symbol: string }, now = new Date().toISOString()): Promise<AssetIntelligence | null> {
  const db = env.DB, w = await worldOf(env, account), me = w.names.get(symbol);
  if (!me) return null;
  const from = back(now, HISTORY * DAY), sector = me.sector === null ? null : `sector:${me.sector}`, peers = w.covered.filter(n => n.symbol !== symbol && (me.crypto ? n.crypto : n.sector !== null && n.sector === me.sector)).map(n => n.symbol);
  const linked = linksOf(symbol).filter(l => w.names.get(l.symbol)?.current), beside = [...new Set([...linked.map(l => l.symbol), ...peers])];
  const [batch, feed, near, articles, asked] = await Promise.all([
    db.batch([
      readingsAt(db, sector ? [symbol, sector] : [symbol], READINGS, now), reportsOf(db, symbol, 11), insidersOf(db, symbol, from, 200), eventsOf(db, symbol, back(now, settings.events.days * DAY), now, FEED), openFindings(db),
      db.prepare(`SELECT reading, substr(as_of, 1, 10) AS day, value, MAX(as_of) AS last FROM intel_readings WHERE subject = ?1 AND reading IN ('overall', 'news') AND as_of BETWEEN COALESCE((SELECT MAX(x.as_of) FROM intel_readings x WHERE x.subject = ?1 AND x.reading = intel_readings.reading AND x.as_of < ?2), ?2) AND ?3 GROUP BY reading, day ORDER BY day`).bind(symbol, from.slice(0, 10), now),
      db.prepare('SELECT substr(hour, 1, 10) AS day, SUM(stories) AS stories, SUM(files) AS files FROM intel_counts WHERE symbol = ?1 AND hour >= ?2 GROUP BY day').bind(symbol, back(from, settings.momentum.baseline_days * DAY).slice(0, 10)),
    ]),
    feedOf(db, { symbols: [symbol], from, before: newest(now), limit: FEED, all: true }), beside.length ? feedOf(db, { symbols: beside, from: back(now, 3 * DAY), before: newest(now), limit: 60 }) : { items: [], sources: [] },
    articlesAsOf(db, symbol, back(now, (settings.momentum.baseline_days + 2) * DAY), now), account === null ? [] : newsAskedAsOf(db, account, symbol, now),
  ]);
  const { threeDays, newestAt, ...counted } = countArticles(articles, asked, now, settings.momentum);
  const [readingRows, reports, insiders, eventRows, open, values, counts] = batch;
  const events = rowsOf<EventRow>(eventRows), group = [symbol, ...peers], oldest = events.at(-1)?.at, reportRows = rowsOf<ReportRow>(reports);
  const [bars, found] = await Promise.all([
    oldest === undefined ? [] : barsAsOf(db, group, new Date(Date.parse(stamp(oldest)) - 10 * DAY).toISOString().slice(0, 10), now.slice(0, 10), now),
    findingsOf(db, w, rowsOf<FindingRow>(open).filter(f => f.subject === symbol || f.subject === sector)),
  ]);
  const closes = finalBars(bars), rows = rowsOf<ReadingRow>(readingRows);
  const readings = READINGS.map(k => { const r = rows.find(x => x.reading === k && x.subject === symbol) ?? rows.find(x => x.reading === k && (k === 'sector' || k === 'macro')); return r ? readingOf(r, now) : noReading(k); });
  return {
    ...frame(env, now, [...feed.sources, ...near.sources, ...found.sources, ...events.map(e => e.source), ...behind(readings), ...(insiders?.results.length ? ['sec'] : []), ...(counts?.results.length ? ['gdelt'] : [])]),
    ...named(w.names, symbol), name: me.name, held: w.held.has(symbol), readings, report: reportOf(reportRows[0]), analyst: settings.on.analyst, history: historyOf(rowsOf<DayValue>(values), rowsOf<DayCount>(counts), now), articles: { ...counted, three_days: threeDays, newest_at: newestAt }, insiders: timelineOf(rowsOf<InsiderRow>(insiders)),
    events: events.map(e => {
      const move = moveAcross(closes.get(symbol) ?? [], stamp(e.at));
      const others = move === null ? [] : peers.flatMap(p => { const own = closes.get(p) ?? [], a = own.find(b => b.sessionDate === move.from), b = own.find(x => x.sessionDate === move.to), bps = a && b ? changeBps(parseDecimal(b.close), parseDecimal(a.close)) : null; return bps === null ? [] : [Number(bps)]; });
      return {
        id: e.id, type: e.type as AssetIntelligence['events'][number]['type'], tone: e.direction === 1 ? 'good' as const : e.direction === -1 ? 'bad' as const : 'neither' as const, weight: e.weight, standing: e.standing, confidence: e.confidence, detail: e.detail, source: SOURCES.find(s => s.id === e.source)?.name ?? e.source,
        url: link(e.url) ?? SOURCES.find(s => s.id === e.source)?.url ?? 'https://www.sec.gov/edgar', at: stamp(e.at), move_bps: move?.bps ?? null, sector_move_bps: others.length < settings.sector.min_members ? null : Math.round(median(others)!),
      };
    }),
    // Those with a written link first, then the sector's, with news before those without.
    findings: found.all, connected: beside.map((s, k) => ({ symbol: s, how: linked[k]?.how ?? 'same_sector' as const, line: near.items.find(i => i.symbol === s)?.line ?? null, linked: k < linked.length }))
      .sort((a, b) => Number(b.linked) - Number(a.linked) || Number(b.line !== null) - Number(a.line !== null)).slice(0, SHOWN).map(({ symbol: s, how, line }) => ({ symbol: s, how, line })), feed: feed.items,
    earlier: reportRows.slice(1).map(r => ({ id: r.id, at: stamp(r.at), line: firstLine(r) })),
  };
}

/** 70. */
export async function readSectors(env: E, account: string | null, now = new Date().toISOString()): Promise<IntelSectors> {
  const db = env.DB, w = await worldOf(env, account), by = sectorsIn(w), shares = w.covered.filter(n => !n.crypto).map(n => n.symbol);
  const [batch, moves, feed] = await Promise.all([
    db.batch([readingsAt(db, [...by.keys()].map(s => `sector:${s}`), ['sector'], now), readingsAt(db, shares, ['overall'], now), storiesSince(db, back(now, DAY), now), openFindings(db)]),
    lastCloses(db, shares, now), feedOf(db, { symbols: null, from: back(now, 3 * DAY), before: newest(now), limit: 600 }),
  ]);
  const overall = bySubject(rowsOf<ReadingRow>(batch[1])), readings = rowsOf<ReadingRow>(batch[0]), lines = grouped(feed.items, i => (i.symbol === null ? null : w.names.get(i.symbol)?.sector ?? null));
  return {
    ...frame(env, now, [...feed.sources, ...behind([...readings, ...overall.values()])]),
    sectors: sectorRowsOf(w, { readings, overall, moves, stories: countsOf(batch[2]), findings: rowsOf<FindingRow>(batch[3]) }).map(s => ({
      ...s, names: by.get(s.sector)!.map(n => ({ symbol: n.symbol, overall: overall.get(n.symbol)?.value ?? null, direction: overall.get(n.symbol)?.direction ?? null })).sort((a, b) => (b.overall ?? -Infinity) - (a.overall ?? -Infinity) || (a.symbol < b.symbol ? -1 : 1)), feed: (lines.get(s.sector) ?? []).slice(0, SHOWN),
    })),
  };
}

/** 71. */
export async function readCrypto(env: E, account: string | null, now = new Date().toISOString()): Promise<IntelCrypto> {
  const db = env.DB, w = await worldOf(env, account), coins = w.covered.filter(n => n.crypto), symbols = coins.map(n => n.symbol);
  const [batch, feed] = await Promise.all([
    db.batch([readingsAt(db, ['crypto'], READINGS, now), readingsAt(db, symbols, ['overall'], now), openFindings(db), db.prepare('SELECT name, day, value, label FROM intel_moods WHERE day <= ? ORDER BY day DESC, fetched_at DESC LIMIT 120').bind(now.slice(0, 10))]),
    symbols.length ? feedOf(db, { symbols, from: back(now, 14 * DAY), before: newest(now), limit: FEED }) : { items: [], sources: [] },
  ]);
  const overall = bySubject(rowsOf<ReadingRow>(batch[1])), open = rowsOf<FindingRow>(batch[2]).filter(f => f.kind === 'risk'), moods = rowsOf<Mood>(batch[3]), market = inOrder(rowsOf<ReadingRow>(batch[0]), now);
  // The newest word on each day, and one index: the one the newest day is of.
  const days = [...new Map(moods.filter(m => m.name === moods[0]!.name).reverse().map(m => [m.day, m])).values()].slice(-HISTORY), today = days.at(-1);
  return {
    ...frame(env, now, [...feed.sources, ...behind([...market, ...overall.values()]), ...(today ? [today.name] : [])]),
    mood: today ? { value: today.value, label: today.label, day: today.day, before: days.at(-2)?.value ?? null, history: days.map(({ day, value }) => ({ day, value })) } : null, market,
    coins: coins.map(({ symbol }) => ({ ...named(w.names, symbol), overall: overall.get(symbol)?.value ?? null, direction: overall.get(symbol)?.direction ?? null, line: feed.items.find(i => i.symbol === symbol)?.line ?? null, risk: open.find(f => f.subject === symbol)?.level as RiskLevel | undefined ?? null })), feed: feed.items,
  };
}

/** 72. */
export async function readFindings(env: E, account: string | null, now = new Date().toISOString()): Promise<IntelFindings> {
  const db = env.DB, w = await worldOf(env, account), held = [...w.held];
  const [batch, feed] = await Promise.all([db.batch([openFindings(db), readingsAt(db, held, ['macro'], now), looked(db, now)]), held.length ? feedOf(db, { symbols: held, from: back(now, WEEK), before: newest(now), limit: 200 }) : { items: [], sources: [] }]);
  const { all, sources } = await findingsOf(db, w, rowsOf<FindingRow>(batch[0])), macro = bySubject(rowsOf<ReadingRow>(batch[1])), worth = w.holdings?.valueCents ?? null;
  // The risk and the opportunity themselves stand above; here is what else touches each holding.
  const linesOf = (symbol: string): FeedItem[] => {
    const own = feed.items.filter(i => i.symbol === symbol && i.tone !== 'neither' && i.kind !== 'risk' && i.kind !== 'opportunity').slice(0, 3), m = macro.get(symbol);
    return m && m.level !== null && m.level !== 'low' ? [...own, { ...readingItem(m), line: `${m.level === 'high' ? 'Depends much' : 'Depends somewhat'} on the economic days ahead`, more: partsLine(m), inferred: true }] : own;
  };
  return {
    ...frame(env, now, [...feed.sources, ...sources]), looked_at: lookedAt(batch[2]), risks: ofKind(all, 'risk'), opportunities: ofKind(all, 'opportunity'),
    exposure: w.holdings === null ? null : w.holdings.held.map(h => ({ symbol: h.symbol, weight_bps: h.valueCents === null || worth === null || worth <= 0n ? null : Number((h.valueCents * 10_000n + worth / 2n) / worth), lines: linesOf(h.symbol) })).sort((a, b) => (b.weight_bps ?? 0) - (a.weight_bps ?? 0) || (a.symbol < b.symbol ? -1 : 1)),
  };
}
const partsLine = (r: ReadingRow): string | null => (JSON.parse(r.parts) as Reading['parts']).slice(0, 3).map(p => `${p.label}: ${p.value}`).join('. ') || null;

/** 73. The day and the month of the spend are London's, as everywhere in the app. */
/** All but how the News page's own sources stand: that is for the route to add, because nothing here may know of them (CMP-015). */
export async function readSources(env: E, _account: string | null, now = new Date().toISOString()): Promise<Omit<IntelSources, 'headlines'>> {
  const db = env.DB, today = london(Date.parse(now)).date, symbols = [...(await shownNames(db)).keys()];
  const [misfits, [sources, spend, aside]] = await Promise.all([misfitsOf(db), db.batch([
    sourceRows(db, now), db.prepare(`SELECT COALESCE(SUM(COALESCE(settled_micro, reserved_micro)), 0) AS month, COALESCE(SUM(IIF(london_date = ?2, COALESCE(settled_micro, reserved_micro), 0)), 0) AS today
      FROM ai_spend WHERE london_date BETWEEN ?1 AND ?2 AND substr(id, 1, 6) = 'intel:'`).bind(`${today.slice(0, 8)}01`, today),
    db.prepare("SELECT COUNT(*) AS n FROM json_each(?1) s CROSS JOIN intel_mentions m ON m.symbol = s.value AND m.state = 'aside' AND m.seen_at BETWEEN ?2 AND ?3").bind(JSON.stringify(symbols), back(now, DAY), now),
  ])]);
  const states = new Map(statesOf(rowsOf(sources), now).map(s => [s.id, s])), cost = rowsOf<{ month: number; today: number }>(spend)[0]!;
  return {
    ...frame(env, now, SOURCES.filter(s => states.get(s.id)!.state !== 'off').map(s => s.id)),
    sources: SOURCES.map(({ id, name, url, uses, stored, ai, kept, credit }) => { const s = states.get(id)!; return { id, name, url, state: s.state, uses, stored, ai, kept, credit, last_ok_at: s.lastOkAt === null ? null : stamp(s.lastOkAt), good_share_pct: s.goodSharePct, items_24h: s.items24h }; }),
    matching: { precision_pct: matching.precision_pct, recall_pct: matching.recall_pct, sample: matching.sample, marked_on: matching.marked_on, aside_24h: rowsOf<{ n: number }>(aside)[0]!.n, names_aside: misfits.size }, spend: { today_micro_usd: cost.today, month_micro_usd: cost.month, limit_micro_usd: Math.round(settings.ai.INTEL_AI_DAILY_USD * 1_000_000) },
  };
}

// ---- portfolio A and portfolio B ----
const CALL: Readonly<Record<string, string>> = { buy: 'Buy', hold: 'Hold', sell: 'Sell' }, said = (word: string): string => CALL[word] ?? 'Not on its list';
const measured = (m: Measures | null): IntelScorecard['a'] => m && { value_cents: Number(m.valueCents), return_bps: Number(m.returnBps), deepest_fall_bps: Number(m.deepestFallBps), swing_bps: m.swingBps === null ? null : Number(m.swingBps), trades: m.trades, winners_pct: m.winnersPct };
const JUDGED = ['overall', 'news', 'insiders', 'events', 'risk', 'opportunity'] as const satisfies readonly ReadingName[];

/** 74. Both the sums and the judgement are the engine's own (`shadowScore`, `readingsJudged`). */
export async function readScorecard(env: E, _account: string | null, now = new Date().toISOString()): Promise<IntelScorecard> {
  const shown = settings.on.shadow_shown, none: Score = { days: 0, beganOn: null, a: null, b: null, line: [], differ: [] };
  const [s, readings] = await Promise.all([shown ? shadowScore(env.DB) : none, readingsJudged(env.DB, now)]), judged = JUDGED.map(reading => readings.find(r => r.reading === reading)!);
  return {
    ...frame(env, now, judged.some(r => r.judged) ? ['gdelt'] : []), runs: settings.on.shadow, kept_back: settings.on.shadow && !shown, days: s.days, began_on: s.beganOn, a: measured(s.a), b: measured(s.b),
    line: s.line.map(d => ({ day: d.day, a_cents: Number(d.a), b_cents: Number(d.b), benchmark_cents: d.benchmark === null ? null : Number(d.benchmark) })), differ: s.differ.map(d => ({ ...d, a: said(d.a), b: said(d.b) })), readings: judged.map(r => ({ reading: r.reading, judged: r.judged, right_pct: r.rightPct })),
  };
}

/** 75. Null when there is no such report, or it wasn't good enough to be kept. */
export async function readReport(env: E, _account: string | null, { id }: { id: string }, now = new Date().toISOString()): Promise<IntelReport | null> {
  const [names, row] = await Promise.all([shownNames(env.DB), env.DB.prepare("SELECT id, subject, as_of AS at, body, dropped FROM intel_reports WHERE id = ? AND outcome = 'ok' AND created_at <= ?").bind(id, now).first<ReportRow>()]);
  if (!row) return null;
  const symbol = symbolOf(row.subject), report = reportOf(row)!, all = LISTS.flatMap(k => report[k].flatMap(s => s.items.map(i => i.source)));
  return { ...frame(env, now, SOURCES.filter(s => all.includes(s.name) || all.includes(s.id)).map(s => s.id)), id: row.id, name: symbol === null ? null : { ...named(names, symbol), name: names.get(symbol)?.name ?? symbol }, report };
}
