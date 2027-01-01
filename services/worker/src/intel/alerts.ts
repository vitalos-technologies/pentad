// What the engine tells the Owner (docs/36-intelligence.md INT-061, docs/62-alerts-and-notifications.md section 5): after an hour's look, what is
// new is held against what they asked to hear of. Each is a row in Notifications; the phone gets the gravest and few of them. No line
// is written by a model but those of a finding, which code wrote as well, and none holds a person's name, an amount held or a balance.
import settings from '../../../../config/intelligence.json';
import { ukDay, ukWhen } from '@pentad/core/format';
import { signed } from '@pentad/shared/intel-words';
import { ALERTS, type IntelAlertChange, type IntelAlerts } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fromLondon } from '../providers/zones.ts';
import { london } from '../run/schedule.ts';
import { nextEarningsAsOf } from '../storage/company.ts';
import { heldNames, shownNames, type ShownName } from '../storage/names.ts';
import { watchedNames } from '../storage/watchlist.ts';
import { notice } from '../storage/notify.ts';
import { ownerDid } from '../storage/owner.ts';
import { DAY, HOUR, back, learnedOf, readingsAt, rowsOf, valuesAt, type Learned } from './answer-rows.ts';
import { DAYS_AGO, ROLE, about, eventWord, small, stamp, subjectWords, symbolOf, tradeLine, type EventRow, type FindingRow, type ReadingRow, type RiskLevel, type TradeRow } from './answer-words.ts';
import { nameOfSource, sourceRows, statesOf, type SourceState } from './source-states.ts';

type E = Pick<Env, 'DB' | 'TRADING_MODE'>;
type Kind = IntelAlerts['kinds'][number]['kind'];
type Wish = IntelAlerts['kinds'][number];
const LEVELS: readonly RiskLevel[] = ['low', 'moderate', 'elevated', 'high', 'critical'];
const rank = (level: RiskLevel): number => LEVELS.indexOf(level);

// ---- what they asked for ----
/** Until they say something else: all of it about what they hold, from `elevated`, and no opportunities. */
const wishFor = (kind: Kind): Wish => ({ kind, on: kind !== 'opportunity', level: 'elevated', names: 'held' });
const NIGHT = { begins: '22:30', ends: '07:00' };
interface Stored extends Wish { /** What was there before they changed this is not told afterwards. */ since: string }
interface Wishes { kinds: Stored[]; quiet: IntelAlerts['quiet'] }

async function wishesOf(db: D1Database, account: string | null): Promise<Wishes> {
  const [prefs, quiet] = await db.batch([
    db.prepare('SELECT kind, on_off AS isOn, level, names, updated_at AS since FROM intel_alert_prefs WHERE account_id = ?').bind(account),
    db.prepare('SELECT begins, ends FROM intel_quiet_hours WHERE account_id = ?').bind(account),
  ]);
  const said = new Map(rowsOf<{ kind: Kind; isOn: number; level: RiskLevel; names: Wish['names']; since: string }>(prefs).map(({ isOn, ...p }) => [p.kind, { ...p, on: isOn === 1 }])), night = rowsOf<typeof NIGHT>(quiet)[0] ?? NIGHT;
  // Without quiet hours both ends are stored as the same time.
  return { kinds: ALERTS.map(kind => said.get(kind) ?? { ...wishFor(kind), since: '' }), quiet: night.begins === night.ends ? null : night };
}
const answerOf = (env: E, { kinds, quiet }: Wishes, now: string): IntelAlerts => ({ as_of: now, mode: env.TRADING_MODE, sample: false, sending: settings.on.alerts, kinds: kinds.map(({ kind, on, level, names }) => ({ kind, on, level, names })), quiet });

export const readAlerts = async (env: E, account: string | null, now = new Date().toISOString()): Promise<IntelAlerts> => answerOf(env, await wishesOf(env.DB, account), now);

/** One kind, or the quiet hours. The same change twice leaves the same settings. */
export async function saveAlerts(env: E, account: string, change: IntelAlertChange, now = new Date().toISOString()): Promise<IntelAlerts> {
  const db = env.DB, before = answerOf(env, await wishesOf(db, account), now), quiet = 'quiet' in change;
  await db.batch([
    ownerDid(db, account, 'intel_alerts', { kind: 'setting', id: quiet ? 'quiet' : change.kind }, { before: quiet ? before.quiet : before.kinds.find(k => k.kind === change.kind), after: quiet ? change.quiet : change }, now),
    quiet
      ? db.prepare('INSERT INTO intel_quiet_hours (account_id, begins, ends, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO UPDATE SET begins = ?2, ends = ?3, updated_at = ?4').bind(account, change.quiet?.begins ?? '00:00', change.quiet?.ends ?? '00:00', now)
      : db.prepare('INSERT INTO intel_alert_prefs (account_id, kind, on_off, level, names, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT DO UPDATE SET on_off = ?3, level = ?4, names = ?5, updated_at = ?6').bind(account, change.kind, change.on ? 1 : 0, change.level, change.names, now),
  ]);
  return readAlerts(env, account, now);
}

const isQuiet = (quiet: IntelAlerts['quiet'], time: string): boolean => quiet !== null && (quiet.begins < quiet.ends ? time >= quiet.begins && time < quiet.ends : time >= quiet.begins || time < quiet.ends);

// ---- what there is to tell ----
interface Word {
  kind: Kind; level: RiskLevel;
  /** A symbol, 'sector:<name>', 'market', 'crypto', or null for a source. */ subject: string | null;
  /** The matter: told once, and again only when it gets graver or this many hours have gone. */ topic: string; again: number;
  /** When it became known. */ at: string; title: string; body: string;
  /** News can be behind it: then it is told only when enough is, and says what. Which way it speaks: better, worse, or, by how much is written alone, neither. */ rests?: -1 | 0 | 1;
  /** So many times its usual news it speaks of. */ times?: number;
  /** Only reported, and no filing stands in: the sites have to tell of this kind of event. */ event?: string;
  /** Where it is from, behind what it rests on. */ end?: string;
}
const { direction, shadow, momentum } = settings;
const ONCE = Infinity, TODAY = 24, MOVED = direction.days * 24;
/** How far a reading must have moved for each level. */
const bySize = (by: number): RiskLevel => (by >= 50 ? 'high' : by >= 25 ? 'elevated' : 'moderate');
const lower = (level: RiskLevel): RiskLevel => LEVELS[Math.max(0, rank(level) - 1)]!;
/** Where it is from and when. SEC dates some things by the day alone. */
const from = (sources: string, at: string, now: string): string => `${sources}, ${at.length === 10 ? ukDay(stamp(at), now) : `${small(ukWhen(at, now))} UK`}.`;
const OUR_SUM = 'Worked out by Pentad';

/** What only a regulator or a court does. */
const REGULATORS = new Set(['investigation', 'lawsuit', 'approval', 'recall']);
/** Bad news of these kinds in a filing can end a company or a coin. */
const GRAVEST = new Set(['bankruptcy', 'delisting', 'accounting', 'hack']);
const WEIGHTS = ['light', 'middling', 'heavy'] as const;
function eventAlert(e: EventRow & Learned, now: string): Word {
  const what = eventWord(e.type) ?? 'Something new', level = (['moderate', 'elevated', 'high'] as const)[e.weight - 1]!, filed = e.standing === 'confirmed';
  const kind = REGULATORS.has(e.type) ? 'regulation' : 'events', side = e.direction === 1 ? 'good for it' : e.direction === -1 ? 'bad for it' : 'neither good nor bad by itself';
  return {
    kind, level: !filed ? lower(level) : e.direction === -1 && GRAVEST.has(e.type) ? 'critical' : level, subject: e.symbol, topic: `${kind}:${e.symbol}:${e.type}`, again: TODAY, at: e.known, title: `${e.symbol}: ${small(what)}${filed ? '' : ' reported'}`, end: from(nameOfSource(e.source), e.at, now), ...(!filed && { rests: 0, event: e.type }),
    body: `${filed ? 'It stands in an official filing.' : 'News sites report it. No filing confirms it yet.'} Pentad counts it as ${WEIGHTS[e.weight - 1]!} and ${side}.`,
  };
}
/** By what it was worth; the two who know most weigh more. */
function tradeAlert(t: TradeRow & Learned, now: string): Word {
  const usd = (t.cents ?? 0) / 100, chief = t.role === 'ceo' || t.role === 'cfo', level: RiskLevel = usd >= 1_000_000 ? (chief ? 'high' : 'elevated') : usd >= 100_000 ? (chief ? 'elevated' : 'moderate') : 'low';
  const why = t.kind === 'buy' ? 'Insiders who buy put their own money in.' : `${t.planned === 0 ? 'No trading plan had set it' : 'The form names no trading plan'}. People sell for many reasons.`;
  return { kind: 'insiders', level, subject: t.symbol, topic: `insiders:${t.symbol}:${t.kind}`, again: TODAY, at: t.known, title: `${t.symbol}: ${small(ROLE[t.role] ?? ROLE.other!)} ${t.kind === 'buy' ? 'bought' : 'sold'}${t.cents ? ` for ${about(t.cents)}` : ''}`, body: `${tradeLine(t)}. ${why} ${from(nameOfSource('sec'), t.at, now)}` };
}
const whose = (subject: string): string => symbolOf(subject) ?? subjectWords(subject).replace(' · Sector', '');
const sentence = (text: string): string => (text === '' ? '' : /[.!?]$/.test(text) ? text : `${text}.`);
interface Body { changed?: string; matters?: string; against?: string[]; evidence?: { kind: string }[] }
/** Evidence that somebody can have written. Prices, the mood of the coins and what an insider filed are none. */
const WRITTEN = new Set(['story', 'event', 'reading']);
function findingAlert(f: FindingRow, now: string): Word {
  const { changed = '', matters = '', against = [], evidence = [] } = JSON.parse(f.body) as Body, risk = f.kind === 'risk';
  const level: RiskLevel = risk ? f.level as RiskLevel : f.strength >= 70 ? 'high' : f.strength >= 50 ? 'elevated' : 'moderate';
  return {
    kind: risk ? 'portfolio_risk' : 'opportunity', level, subject: f.subject, topic: `${f.kind}:${f.id}`, again: ONCE, at: f.changedAt, title: risk ? `${whose(f.subject)}: ${level} risk` : `${whose(f.subject)}: an opportunity to look at`, end: from(OUR_SUM, f.changedAt, now),
    ...(evidence.some(e => WRITTEN.has(e.kind)) && { rests: risk ? -1 : 1 }),
    body: [sentence(changed), sentence(matters), risk || !against[0] ? '' : `Against it: ${small(sentence(against[0]))}`].filter(Boolean).join(' '),
  };
}
/** Three words on one reading, the gravest first: what spoke for a name is gone, it goes against the daily run's own call, or it moved. */
function overallAlerts(r: ReadingRow, was: number | null, call: { action: string; at: string } | undefined, now: string): Word[] {
  const v = r.value, symbol = r.subject, common = { subject: symbol, again: MOVED, at: r.at, end: from(OUR_SUM, r.at, now) }, out: Word[] = [];
  if (v === null) return out;
  const then = was === null ? '' : `, was ${signed(was)} ${DAYS_AGO}`;
  if (was !== null && was >= shadow.plus_from && v < 0) out.push({ ...common, rests: -1, kind: 'thesis', level: v <= shadow.minus_from ? 'high' : 'elevated', topic: `thesis:${symbol}`, title: `${symbol}: what spoke for it is gone`, body: `The overall reading is ${signed(v)}${then}. The good news it rested on is outweighed now.` });
  const against = call && ((call.action === 'buy' && v <= shadow.minus_from) || (call.action === 'sell' && v >= shadow.plus_from));
  if (against) out.push({ ...common, rests: v < 0 ? -1 : 1, kind: 'disagreement', level: Math.abs(v) >= 50 ? 'high' : 'elevated', topic: `disagreement:${symbol}:${call.action}`, title: `${symbol}: the signs disagree`, body: `The daily run said ${call.action === 'buy' ? 'Buy' : 'Sell'} on ${ukDay(call.at, now)}, and the overall reading is ${signed(v)}${then}. The run looks at more than news.` });
  const by = was === null ? 0 : Math.round(v) - Math.round(was);
  if (Math.abs(by) >= direction.moved_by) out.push({ ...common, rests: by > 0 ? 1 : -1, kind: 'sentiment', level: bySize(Math.abs(by)), topic: `sentiment:${symbol}:${by > 0 ? 'up' : 'down'}`, title: `${symbol}: sentiment turned ${by > 0 ? 'better' : 'worse'}`, body: `The overall reading is ${signed(v)}${then}.` });
  return out;
}
/** A locked phone shows these words: how many of the sector's names are held, and never which. */
function sectorAlert(r: ReadingRow, was: number | null, held: number, now: string): Word[] {
  const by = r.value === null || was === null ? 0 : Math.round(r.value) - Math.round(was);
  if (Math.abs(by) < direction.moved_by) return [];
  return [{ rests: by > 0 ? 1 : -1, end: from(OUR_SUM, r.at, now), kind: 'sector', level: bySize(Math.abs(by)), subject: r.subject, topic: `sector:${r.subject.slice(7)}:${by > 0 ? 'up' : 'down'}`, again: MOVED, at: r.at, title: `${whose(r.subject)}: the sector turned ${by > 0 ? 'better' : 'worse'}`, body: `Sector sentiment is ${signed(r.value!)}, was ${signed(was!)} ${DAYS_AGO}.${held ? ` You hold ${held} ${held === 1 ? 'stock' : 'stocks'} in it.` : ''}` }];
}
const newsAlert = (r: ReadingRow, now: string): Word[] => (r.value === null || r.level !== 'unusual' ? [] : [{
  rests: 0, times: r.value, end: from('GDELT', r.at, now), kind: 'news', level: r.value >= 2 * momentum.unusual_times ? 'high' : 'elevated', subject: r.subject, topic: `news:${r.subject}`, again: MOVED, at: r.at, title: `${r.subject}: ${r.value.toFixed(1)}\u00d7 its usual news`,
  body: `Far more is written about it than on a usual day. That can have one cause or none; its page shows the stories.`,
}]);
/** One silence is one word, however long it lasts. */
const sourceAlert = (s: SourceState, now: string): Word => ({
  kind: 'source', level: 'elevated', subject: null, topic: `source:${s.id}:${s.lastOkAt ?? 'none'}`, again: ONCE, at: now, title: `${nameOfSource(s.id)} doesn't answer`,
  body: `${s.lastOkAt === null ? 'It gave no good answer in seven days.' : `Its last good answer came ${small(ukWhen(s.lastOkAt, now))} UK.`} What rests on it gets old until it answers again. The other sources go on.`,
});
const WHEN: Record<string, string> = { bmo: ', before the US market opens', amc: ', after the US market closes' };

// ---- what it rests on ----
/** So many owners of sites we know have to point its way, or something filed: one site that nobody knows could write a message to the phone otherwise (INT-063). */
const KNOWN_OWNERS = 3;
/** A tone this far from the name's own usual one points a way, as in the readings (`pushOf`). */
export const TONE_TELLS = 0.8;
interface Behind { sites: number; filings: number; trades: number }
const NOTHING: Behind = { sites: 0, filings: 0, trades: 0 };
/** How much is written is not borne out by a filing, and anybody can write much: what known sites tell must be as unusual without the rest, against a usual day of all of them. */
async function loudness(db: D1Database, symbol: string, { times, at }: { times: number; at: string }, now: string): Promise<Behind> {
  const day = await db.prepare('SELECT COUNT(*) AS n, SUM(best_standing >= 1) AS known FROM intel_stories WHERE symbol = ?1 AND last_seen >= ?2 AND first_seen BETWEEN ?2 AND ?3').bind(symbol, back(at, DAY), at).first<{ n: number; known: number | null }>(), known = day?.known ?? 0;
  return day && known >= settings.momentum.min_stories && times * known / day.n >= settings.momentum.unusual_times ? { ...NOTHING, sites: (await behind(db, [symbol], 0, now)).sites } : NOTHING;
}
/** What points that way among the newest: as far back as a story counts in the readings. `event`: only the sites that tell of it. */
async function behind(db: D1Database, symbols: readonly string[], side: -1 | 0 | 1, now: string, event: string | null = null): Promise<Behind> {
  const names = JSON.stringify(symbols), since = back(now, settings.stories.too_old_hours * HOUR);
  const [news, filed, traded] = await db.batch([
    db.prepare(`WITH usual AS (SELECT symbol, SUM(tone_sum) / SUM(articles) AS tone FROM intel_counts WHERE symbol IN (SELECT value FROM json_each(?1)) AND hour BETWEEN ?5 AND ?3 AND articles > 0 GROUP BY symbol HAVING COUNT(DISTINCT substr(hour, 1, 10)) >= ?6)
      SELECT COUNT(DISTINCT a.owner_key) AS n FROM json_each(?1) s CROSS JOIN intel_mentions m ON m.symbol = s.value AND m.state = 'counts' AND m.seen_at BETWEEN ?2 AND ?3 JOIN intel_articles a ON a.id = m.article_id LEFT JOIN usual u ON u.symbol = m.symbol
      WHERE a.standing >= 1 AND (?8 IS NULL OR a.event_type = ?8) AND (?4 = 0 OR CASE WHEN a.direction IN (-1, 1) THEN a.direction = ?4 ELSE (a.tone - u.tone) * ?4 > ?7 END)`).bind(names, since, now, side, back(now, settings.momentum.baseline_days * DAY), settings.momentum.min_days, TONE_TELLS, event),
    db.prepare("SELECT COUNT(DISTINCT ref) AS n FROM intel_events WHERE symbol IN (SELECT value FROM json_each(?1)) AND standing = 'confirmed' AND announced_at BETWEEN ?2 AND ?3 AND (?4 = 0 OR direction = ?4)").bind(names, since, now, side),
    db.prepare("SELECT COUNT(DISTINCT accession) AS n FROM intel_insiders WHERE symbol IN (SELECT value FROM json_each(?1)) AND filed_at BETWEEN ?2 AND ?3 AND kind IN ('buy', 'sale') AND planned IS NOT 1 AND (?4 = 0 OR kind = CASE ?4 WHEN 1 THEN 'buy' ELSE 'sale' END)").bind(names, since, now, side),
  ]);
  const count = (result: D1Result | undefined): number => rowsOf<{ n: number }>(result)[0]?.n ?? 0;
  return event === null ? { sites: count(news), filings: count(filed), trades: count(traded) } : { ...NOTHING, sites: count(news) };
}
/** One filing among the many names of a sector says nothing about the sector. */
const isEnough = (b: Behind, subject: string): boolean => b.sites >= KNOWN_OWNERS || (symbolOf(subject) !== null && b.filings + b.trades > 0);
const many = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
function restsOn({ sites, filings, trades }: Behind): string {
  const all = [sites && `news from ${many(sites, 'known site')}`, filings && many(filings, 'filing'), trades && many(trades, 'insider trade')].filter(Boolean);
  return `Rests on ${all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)!}` : all[0]!}.`;
}

// ---- telling it ----
/** To the phone in one London day, of all kinds together. */
const A_DAY = 6;
const linkOf = (w: Word): string => { if (w.kind === 'source') return '/intelligence/sources'; const symbol = symbolOf(w.subject!); return symbol === null ? '/intelligence/findings' : `/intelligence/${encodeURIComponent(symbol)}`; };
const clip = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1).replace(/\s+\S*$/, '')}\u2026`);

/** Who is told, and what was told already. */
interface To { /** Whose daily run is meant. */ account: string; wishes: Wishes; held: ReadonlySet<string>; pinned: readonly string[]; /** Of these matters, and of today how many went to the phone. */ past: (topics: readonly string[], midnight: string) => Promise<Past> }
interface Past { told: { topic: string; level: RiskLevel; at: string }[]; today: number; /** That there is more was said today. */ more: boolean }
interface Due { words: (Word & { under: Behind | null })[]; /** Those that go to the phone. */ loud: ReadonlySet<Word>; /** How many didn't get there for the day's number alone. */ rest: number; /** Whether one line may say so. */ room: boolean; date: string }

/** What is new since the last look, as they asked for it. */
async function dueFor(db: D1Database, { account, wishes: { kinds, quiet }, held, pinned, past }: To, now: string): Promise<Due> {
  const { date, time } = london(Date.parse(now)), cut = back(now, DAY), names = await shownNames(db);
  const wish = new Map(kinds.map(k => [k.kind, k])), night = isQuiet(quiet, time), covered = [...names.values()].filter(n => n.current);
  const inScope: Record<Wish['names'], (n: ShownName) => boolean> = { held: n => held.has(n.symbol), pinned: n => pinned.includes(n.symbol), all: () => true };
  const touched = (subject: string): ShownName[] => covered.filter(n => (subject === 'market' ? true : subject === 'crypto' ? n.crypto : subject.startsWith('sector:') ? n.sector === subject.slice(7) : n.symbol === subject));
  /** Held: it may have left the list and still be held. */
  const isHeld = (subject: string | null): boolean => subject !== null && (held.has(subject) || touched(subject).some(n => held.has(n.symbol)));
  const wanted = (w: Word): boolean => { const k = wish.get(w.kind)!; return k.on && rank(w.level) >= rank(k.level) && w.at >= k.since && (w.subject === null || (k.names === 'held' && isHeld(w.subject)) || touched(w.subject).some(inScope[k.names])); };

  const sectors = [...new Set(covered.flatMap(n => (n.sector === null ? [] : [`sector:${n.sector}`])))], own = [...new Set([...covered.map(n => n.symbol), ...held])], before = back(now, direction.days * DAY), results = wish.get('earnings')!;
  const [[readings, was, sectorNow, sectorWas, calls, sources], fresh, earnings] = await Promise.all([
    db.batch([
      readingsAt(db, own, ['overall', 'momentum'], now), valuesAt(db, own, ['overall'], before), readingsAt(db, sectors, ['sector'], now), valuesAt(db, sectors, ['sector'], before),
      db.prepare("SELECT c.symbol, c.action, c.created_at AS at FROM calls c WHERE c.run_id = (SELECT id FROM runs WHERE account_id = ?1 AND kind = 'daily' AND created_at BETWEEN ?2 AND ?3 ORDER BY created_at DESC LIMIT 1)").bind(account, back(now, 7 * DAY), now), sourceRows(db, now),
    ]),
    learnedOf(db, cut, now),
    // Told by day, not at night: the first look of a day falls into it.
    results.on && !night ? nextEarningsAsOf(db, own.filter(s => isHeld(s) || results.names !== 'held'), date, now) : [],
  ]);
  const values = (result: D1Result | undefined): Map<string, number | null> => new Map(rowsOf<{ subject: string; value: number | null }>(result).map(r => [r.subject, r.value])), then = values(was), sectorThen = values(sectorWas), call = new Map(rowsOf<{ symbol: string; action: string; at: string }>(calls).map(c => [c.symbol, c]));
  const recent = (result: D1Result | undefined): ReadingRow[] => rowsOf<ReadingRow>(result).filter(r => r.at >= cut);

  const found: Word[] = [
    ...fresh.findings.map(f => findingAlert(f, now)), ...fresh.events.map(e => eventAlert(e, now)), ...fresh.trades.map(t => tradeAlert(t, now)),
    // One reading, one word about it: the gravest that was asked for.
    ...recent(readings).flatMap(r => (r.reading === 'momentum' ? newsAlert(r, now) : overallAlerts(r, then.get(r.subject) ?? null, call.get(r.subject), now).filter(wanted).slice(0, 1))),
    ...recent(sectorNow).flatMap(r => sectorAlert(r, sectorThen.get(r.subject) ?? null, touched(r.subject).filter(n => held.has(n.symbol)).length, now)),
    ...earnings.filter(e => Date.parse(e.date) - Date.parse(date) <= DAY).map((e): Word => ({ kind: 'earnings', level: 'elevated', subject: e.symbol, topic: `earnings:${e.symbol}:${e.date}`, again: ONCE, at: now, title: `${e.symbol}: results are near`, body: `They are expected on ${ukDay(`${e.date}T12:00:00.000Z`, now)}${WHEN[e.hour ?? ''] ?? ''}. A price can move far on such a day. From Finnhub, ${small(ukWhen(e.fetchedAt, now))} UK.` })),
    ...statesOf(rowsOf(sources), now).filter(s => s.state === 'down').map(s => sourceAlert(s, now)),
  ].filter(wanted).sort((a, b) => Number(isHeld(b.subject)) - Number(isHeld(a.subject)) || rank(b.level) - rank(a.level) || (a.at < b.at ? 1 : a.at > b.at ? -1 : a.topic < b.topic ? -1 : 1));
  if (!found.length) return { words: [], loud: new Set(), rest: 0, room: false, date };

  const { told, today, more } = await past([...new Set(found.map(w => w.topic))], fromLondon(date, '00:00')), seen = new Set<string>();
  const isNew = (w: Word): boolean => { if (seen.has(w.topic)) return false; seen.add(w.topic); return !told.some(t => t.topic === w.topic && rank(t.level) >= rank(w.level) && (Date.parse(now) - Date.parse(t.at)) / HOUR < w.again); };
  // What rests on too little is not told at all. Its page shows the reading all the same, and the next look asks again.
  const words = (await Promise.all(found.filter(isNew).map(async (w): Promise<Due['words'][number] | null> => {
    const under = w.rests === undefined ? null : w.times !== undefined ? await loudness(db, w.subject!, { times: w.times, at: w.at }, now) : await behind(db, touched(w.subject!).map(n => n.symbol).concat(symbolOf(w.subject!) ?? []), w.rests, now, w.event);
    return under && !isEnough(under, w.subject!) ? null : { ...w, under, body: [w.body, under && restsOn(under), w.end].filter(Boolean).join(' ') };
  }))).filter(w => w !== null);

  // One about a name goes to the phone and the rest of that name stands beside it in the app. The last two places of a day are kept: one for the
  // line that says there is more, one for something critical about a holding.
  let sent = today, rest = 0;
  const loud = new Set<Word>(), subjects = new Set<string>();
  for (const w of words) {
    const subject = w.subject ?? w.topic, urgent = w.level === 'critical' && isHeld(w.subject);
    if ((night && !urgent) || subjects.has(subject)) continue;
    subjects.add(subject);
    if (sent < (urgent ? A_DAY : A_DAY - 2)) { loud.add(w); sent++; } else rest++;
  }
  return { words, loud, rest, room: !more && sent < A_DAY, date };
}

/**
 * Run after each look. The same matter is one notice, whoever asks again and however often: its key is made of the matter, its level and, for what
 * may be told again, the time it became known. `phone`: how many of the notices may go to the phone.
 */
export async function tellAlerts(env: E, account: string, now = new Date().toISOString()): Promise<{ told: number; phone: number }> {
  if (!settings.on.alerts) return { told: 0, phone: 0 };
  const db = env.DB, [wishes, held, pinned] = await Promise.all([wishesOf(db, account), heldNames(db, account), watchedNames(db, account)]);
  const { words, loud, rest, room, date } = await dueFor(db, { account, wishes, held, pinned, past: async (topics, midnight) => {
    const [past, sent] = await db.batch([
      // By the key's own index: "intel:<topic>:<level>", and the time for what may be told again.
      db.prepare("SELECT s.value AS topic, substr(n.dedupe_key, 8 + length(s.value)) AS rest, n.created_at AS at FROM json_each(?1) s CROSS JOIN notifications n ON n.dedupe_key >= 'intel:' || s.value || ':' AND n.dedupe_key < 'intel:' || s.value || ';'").bind(JSON.stringify(topics)),
      db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(kind = 'intel_more'), 0) AS more FROM notifications WHERE account_id = ? AND created_at >= ? AND silent = 0 AND kind LIKE 'intel~_%' ESCAPE '~'").bind(account, midnight),
    ]), { n, more } = rowsOf<{ n: number; more: number }>(sent)[0]!;
    return { told: rowsOf<{ topic: string; rest: string; at: string }>(past).map(t => ({ topic: t.topic, level: t.rest.split(':')[0] as RiskLevel, at: t.at })), today: n, more: more > 0 };
  } }, now), statements: D1PreparedStatement[] = [];
  const put = (kind: string, title: string, body: string, link: string, dedupeKey: string, silent: boolean, symbol: string | null): void => { statements.push(notice(db, { accountId: account, kind: `intel_${kind}`, category: 'alerts', title: clip(title, 120), body: clip(body, 480), link, dedupeKey, silent, ...(symbol === null ? {} : { symbol }) }, now)); };
  for (const w of words) put(w.kind, w.title, w.body, linkOf(w), `intel:${w.topic}:${w.level}${w.again === ONCE ? '' : `:${w.at}`}`, !loud.has(w), w.subject === null ? null : symbolOf(w.subject));
  const line = rest > 0 && room;
  if (line) put('more', `${rest} more ${rest === 1 ? 'alert' : 'alerts'} on Intelligence`, 'What else comes today stands in Notifications only, unless something critical comes for a stock or coin you hold.', '/intelligence/findings', `intel:more:${date}`, false, null);
  if (statements.length) await db.batch(statements);
  return { told: words.length, phone: loud.size + (line ? 1 : 0) };
}

// ---- before they are switched on ----
/** Of each what it is about, and nothing of its words: matter, level, whether it would go to the phone, and how many sites, filings and insider trades are behind it. */
const noted = (w: Due['words'][number], phone: boolean): string => [w.topic, w.level, phone ? 1 : 0, ...(w.under ? [w.under.sites, w.under.filings, w.under.trades] : [])].join('|');
/**
 * What would be told if alerts were on, to somebody who changed no setting and asked for every name. Nothing is sent and nothing held is looked at: what it finds is written in the
 * hour's own row, where the next hour finds it again. scripts/gate_intel_live.mjs counts them, and the seats read that before alerts are switched on (INT-064).
 */
export async function countAlerts(env: E, account: string, now = new Date().toISOString()): Promise<{ told: number; note: string | null }> {
  const db = env.DB, kinds = ALERTS.map(kind => ({ ...wishFor(kind), names: 'all' as const, since: '' }));
  const { words, loud } = await dueFor(db, { account, wishes: { kinds, quiet: NIGHT }, held: new Set(), pinned: [], past: async (_, midnight) => {
    const { results } = await db.prepare("SELECT note, finished_at AS at FROM intel_fetches WHERE source = 'alerts_counted' AND ok = 1 AND note IS NOT NULL AND started_at < ? ORDER BY started_at").bind(now).all<{ note: string; at: string }>();
    const told = results.flatMap(r => r.note.split('\n').map(line => { const [topic, level, phone] = line.split('|') as [string, RiskLevel, string]; return { topic, level, phone: phone === '1', at: r.at }; }));
    return { told, today: told.filter(t => t.phone && t.at >= midnight).length, more: false };
  } }, now);
  return { told: words.length, note: words.map(w => noted(w, loud.has(w))).join('\n') || null };
}
