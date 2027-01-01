// Was a reading right, and what would past evenings have said (docs/36-intelligence.md sections 4 and 6). Pure: rows and bars are handed in.
// Measured on days that are over; a result here promises nothing about the next ones, and few of them prove nothing.
import { assess as assessName, rank, roseTooFast, type NameState } from '../candidates.ts';
import type { ManagerDecision } from '../manager.ts';
import type { TradingRules } from '../rules.ts';
import { DEFAULT_TECHNICALS_RULES, WEEK_CLOSES, technicals } from '../technicals.ts';
import { assess, type Assessed, type World } from './assess.ts';
import type { SectorSettings } from './macro.ts';
import { DAY, median, type DayBar, type IntelRules, type NameFacts, type ReadingName, type StoryRow } from './rows.ts';
import { asTraded, decide, engineSignal, measuresOf, openBook, settle, type Book, type Calls, type Change, type Measures, type Signals, type Terms, type Trade } from './shadow.ts';

export interface Point { subject: string; reading: ReadingName; value: number | null; at: string }
export interface Judged { reading: ReadingName; judged: number; right: number; /** Null below ten: too few to say. */ rightPct: number | null }
/** From how far from zero on a reading claims anything: this one place says so for the judge and for the query that finds the claims. The others claim nothing that a price could answer. */
export const CLAIMS_FROM = { news: 25, insiders: 25, events: 25, overall: 25, risk: 40, opportunity: 30 } as const satisfies Partial<Record<ReadingName, number>>;
/** Which way: a risk says worse, all others go by their sign. */
const claimOf = ({ reading, value }: Point): number => (value === null || Math.abs(value) < ((CLAIMS_FROM as Partial<Record<ReadingName, number>>)[reading] ?? Infinity) ? 0 : reading === 'risk' ? -1 : Math.sign(value));
const LEAST = 10, LEAST_PEERS = 3;

type Priced = Pick<NameFacts, 'symbol' | 'assetClass' | 'sector' | 'bars'>;
/**
 * Five sessions later, against the sector: from the first open on a day after the reading to the close of the fifth session. Right is when the name
 * then did better than the median of the others in its sector where the reading was good, or worse where it was bad. A reading that goes on
 * saying the same is one claim: the next one of a name counts only from the evening on which the five sessions of the last are over.
 */
export function judge(points: readonly Point[], names: readonly Priced[], sessions = 5): Judged[] {
  const by = new Map(names.map(n => [n.symbol, n])), until = new Map<string, string>(), out = new Map<ReadingName, { judged: number; right: number }>();
  for (const p of [...points].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
    const n = by.get(p.subject), way = claimOf(p), key = `${p.subject} ${p.reading}`, day = p.at.slice(0, 10);
    if (!n || way === 0 || day < (until.get(key) ?? '')) continue;
    const from = n.bars.findIndex(b => b.day > day), first = n.bars[from], last = n.bars[from + sessions - 1];
    if (from < 0 || !first || !last) continue; // not over yet
    const own = ran(first, last), peers = names.filter(o => o.symbol !== n.symbol && o.assetClass === n.assetClass && (n.assetClass === 'crypto' || o.sector === n.sector))
      .flatMap(o => { const a = o.bars.find(b => b.day === first.day), z = o.bars.find(b => b.day === last.day); return a && z ? [ran(a, z)] : []; });
    if (peers.length < LEAST_PEERS) continue;
    until.set(key, last.day);
    const apart = own - median(peers)!, had = out.get(p.reading) ?? { judged: 0, right: 0 };
    out.set(p.reading, { judged: had.judged + 1, right: had.right + (Math.sign(apart) === way ? 1 : 0) });
  }
  return (Object.keys(CLAIMS_FROM) as ReadingName[]).map(reading => { const { judged, right } = out.get(reading) ?? { judged: 0, right: 0 }; return { reading, judged, right, rightPct: judged < LEAST ? null : Math.round(100 * right / judged) }; });
}
const ran = (a: DayBar, z: DayBar): number => Number((z.close - a.open) * 1_000_000n / a.open);

/** Rows that were fetched long after their day, for a replay: each counts from the time its source gives it. How much later we would have had it, nobody can tell. */
export const atSourceTime = (n: NameFacts): NameFacts => ({ ...n, insiders: n.insiders.map(i => ({ ...i, fetchedAt: i.filedAt })), events: n.events.map(e => ({ ...e, fetchedAt: e.announcedAt })), bars: n.bars.map(b => ({ ...b, fetchedAt: b.closedAt })) });

export interface Past {
  /** The evenings to play, oldest first, one a day. */ evenings: readonly { day: string; asOf: string }[];
  /** Everything but the stories, which are put together anew for each evening from what was seen by then. */ world: World; storiesAt: (asOf: string) => ReadonlyMap<string, readonly StoryRow[]>;
  terms: ReadonlyMap<string, Terms>; sessions: ReadonlySet<string>; changes: readonly Change[]; startingCashCents: bigint;
}
export interface Played { values: bigint[]; trades: Trade[]; book: Book; measures: Measures | null }
/**
 * Past evenings, each with only what was known by then. No AI is asked, so neither portfolio is the one that runs today: A buys and sells by the
 * trend check alone, as the code-only replay does, and B by the same rule with the engine's signal as a second check.
 */
export function replayIntel(past: Past, settings: SectorSettings, r: IntelRules, rules: TradingRules, signal: { plus_from: number; minus_from: number; min_confidence: number }): { points: Point[]; judged: Judged[]; a: Played; b: Played } {
  const points: Point[] = [], days: { asOf: string; all: Map<string, number | null> }[] = [], names = past.world.names.map(atSourceTime), bars = new Map(past.world.names.map(n => [n.symbol, new Map(n.bars.map(b => [b.day, b]))]));
  /** What an earlier evening said, the last one that was so many days before. */
  const ago = (asOf: string, n: number, key: string): number | null | undefined => { const by = new Date(Date.parse(asOf) - n * DAY).toISOString(); for (let k = days.length - 1; k >= 0; k--) if (days[k]!.asOf <= by) return days[k]!.all.get(key); return undefined; };
  let a: Played | null = null, b: Played | null = null;
  for (const { day, asOf } of past.evenings) {
    const stories = past.storiesAt(asOf), world = { ...past.world, names: names.map(n => ({ ...n, stories: stories.get(n.symbol) ?? [] })) };
    const said = assess(world, settings, asOf, r, (subject, reading) => ({ day1: ago(asOf, 1, `${subject} ${reading}`), day3: ago(asOf, r.direction.days, `${subject} ${reading}`) }));
    const now = said.flatMap(s => s.readings.map(x => ({ subject: s.subject, reading: x.reading, value: x.value, at: asOf })));
    points.push(...now);
    days.push({ asOf, all: new Map(now.map(p => [`${p.subject} ${p.reading}`, p.value])) });
    const { marks, a: callsA, b: callsB } = codeCalls(names, bars, said, asOf, day, past, rules, signal);
    const step = (had: Played | null, calls: Calls): Played => {
      const went = had ? settle(had.book, { to: day, sessions: past.sessions, bar: (symbol, d) => bars.get(symbol)?.get(d), changes: past.changes, terms: past.terms, marks }, rules) : { book: openBook(day, past.startingCashCents), trades: [] };
      const next = decide(went.book, calls, { terms: past.terms, marks }, had?.book.valueCents ?? past.startingCashCents, rules).book;
      return { values: [...had?.values ?? [], went.book.valueCents], trades: [...had?.trades ?? [], ...went.trades], book: next, measures: null };
    };
    a = step(a, callsA); b = step(b, callsB);
  }
  if (!a || !b) throw new RangeError('a replay needs an evening');
  return { points, judged: judge(points, names), a: { ...a, measures: measuresOf(a.values, a.trades) }, b: { ...b, measures: measuresOf(b.values, b.trades) } };
}

function codeCalls(names: readonly NameFacts[], bars: ReadonlyMap<string, ReadonlyMap<string, DayBar>>, said: readonly Assessed[], asOf: string, day: string, past: Past, rules: TradingRules, signal: Parameters<typeof engineSignal>[2]) {
  const marks = new Map<string, bigint>(), signals = { a: new Map<string, Signals>(), b: new Map<string, Signals>() }, states = { a: [] as NameState[], b: [] as NameState[] }, readings = new Map(said.map(s => [s.subject, s.readings]));
  for (const n of names) {
    const own = n.bars.filter(x => x.closedAt <= asOf), last = own.at(-1), coin = n.assetClass === 'crypto', closes = own.map(x => x.close);
    if (!last || !past.terms.has(n.symbol)) continue;
    marks.set(n.symbol, asTraded(bars.get(n.symbol)!.get(last.day)!, n.symbol, last.day, past.changes).close);
    const week = WEEK_CLOSES[n.assetClass], need = DEFAULT_TECHNICALS_RULES.window + DEFAULT_TECHNICALS_RULES.risingWeeks * week, t = technicals(closes.slice(-need), week), value = (name: ReadingName): number | null => readings.get(n.symbol)?.find(x => x.reading === name)?.value ?? null;
    const overall = value('overall'), s = engineSignal(overall, value('confidence'), signal) ?? '=';
    const state = { symbol: n.symbol, carried: false, fundamentalsScore: null, warned: false, aboveBps: t.aboveBps ?? null, roseTooFast: roseTooFast(closes, rules.chaseGuard.limitBps[n.assetClass], rules.chaseGuard.sessions), eventStop: null, priceFresh: coin || last.day === day, tradable: true, held: false, hasOpenOrder: false, pinned: false };
    for (const [k, sentiment] of [['a', '='], ['b', s]] as const) {
      const checks: Signals = { fundamentals: '=', sentiment, technicals: t.signal };
      signals[k].set(n.symbol, checks); states[k].push({ ...state, signals: checks, bullishPct: k === 'b' && overall !== null ? 50 + overall / 2 : null });
    }
  }
  const calls = (k: 'a' | 'b') => {
    const best = rank(states[k].map(s => assessName(s, { ...rules.candidates, minPluses: 1 }))).filter(c => c.eligible).slice(0, rules.candidates.shortlistSize);
    return { list: best.map(c => ({ symbol: c.symbol, eligible: true })), decisions: best.map((c): ManagerDecision => ({ symbol: c.symbol, action: 'buy', weight_pct: Number(rules.sizing.defaultWeightBps) / 100, reason: 'By rule: a check speaks for it and none against it.' })), signals: signals[k] };
  };
  return { marks, a: calls('a'), b: calls('b') };
}
