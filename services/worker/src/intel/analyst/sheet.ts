// What the analyst is shown (docs/36-intelligence.md section 5): items, each one line that code wrote from a stored row, and beside them every sentence that
// a report may say of them (ADR-044). Only an official source's page may stand beside its line, as data. A headline never can: no row of the engine holds one
// (INT-011). Whether a source may get here at all is the register's to say (INT-010). Pure: the rows and the register are handed in.
import config from '../../../../../config/intelligence.json' with { type: 'json' };
import { londonDate } from '@pentad/core/days';
import { cleanText, speaksToAWriter } from '../../agents/clean.ts';
import { longDate } from '../../agents/facts.ts';
import { hashOf } from '../../agents/build.ts';
import { CHOSEN, type Kind, type ListName, type Touch } from './answer.ts';
import { amount, quantity } from '../../agents/values.ts';
import { parseDecimal } from '@pentad/core/decimal';
import { moodWord, periodWords, releaseTitle } from '@pentad/core/intel/releases';

/** What stands behind an item. */
export type Standing = 'confirmed' | 'reported' | 'worked out' | 'inferred' | 'missing';
export interface Item { id: string; is: Standing; says: string; /** What a reading was worked out from. */ from?: string[]; /** An official page's own words. */ text?: string; /** The parts of the report it may be chosen for. */ lists: ListName[]; /** What it may be said to touch. */ touches?: readonly Touch[] }
export interface Sheet { subject: string; name: string; about: 'a company' | 'a coin' | 'the market'; as_of: string; items: Item[] }
/** What the Owner sees of an item under a statement. It never goes to the model. */
export interface Ref { label: string; source: string; url: string | null }
/** One thing that can be told, with all that code says of it. */
export interface Entry {
  /** What the model sees of it, or null where only code places it. */
  item: Omit<Item, 'id'> | null;
  refs: Ref[]; kind: Kind;
  /** Its sentence in each part where it may stand. */
  lines: Partial<Record<ListName, string>>;
  /** Where it stands whatever is chosen: what speaks against the picture, what is open and what is missing. */
  always: ListName[];
  /** The more, the further up it stands there. */
  weight: number;
  touch?: (t: Touch) => string;
}
export interface Built { about: Omit<Sheet, 'items'>; entries: Entry[]; /** Pages left off because they tell a writer what to say. */ planted: number }

export type Ai = 'yes' | 'figures' | 'no';
/** config/intel-sources.json, as far as it decides here. */
export interface Register { sources: readonly { id: string; name: string; ai: string }[] }
/** A source that isn't in the register is a no, and so is a word in it that nobody knows. */
export function aiOf(register: Register, id: string): Ai {
  const said = register.sources.filter(s => s.id === id).map(s => s.ai);
  return said.length === 1 && (said[0] === 'yes' || said[0] === 'figures') ? said[0] : 'no';
}

export interface ReadingRow { subject: string; reading: string; value: number | null; level: string | null; direction: string | null; freshness: string; why: string | null; /** JSON, [{label, value}] */ parts: string; /** JSON, [{kind, id}] */ evidence: string; as_of: string }
export interface StoryRow { id: string; symbol: string; event_type: string | null; direction: number | null; articles: number; sites: number; best_standing: number; tone: number | null; lead_url: string; lead_site: string; first_seen: string; last_seen: string }
export interface InsiderRow { id: string; symbol: string; role: string; kind: string; planned: number | null; qty: string; value_cents: number | null; held_after: string | null; traded_on: string; url: string }
export interface EventRow { id: string; symbol: string; type: string; direction: number; weight: number; standing: string; source: string; url: string; detail: string | null; announced_at: string; /** The page's own text, where it was kept. */ text: string | null }
/** `title`: its office's own, which only chooses among our words (`releaseTitle`). */
export interface MacroRow { id: string; series: string; period: string; value: string | null; unit: string | null; title: string; state: string; source: string; url: string; at: string; text: string | null }
export interface MoodRow { id: string; name: string; day: string; value: number; label: string }
export interface FindingRow { id: string; kind: string; subject: string; level: string; /** JSON: changed, matters, triggers, against, ahead, risks, ends. */ body: string }
export type Holding = 'no' | 'small' | 'medium' | 'large';
export interface Rows {
  /** A symbol, or 'market'. */
  subject: string;
  name: string;
  crypto: boolean;
  asOf: string;
  /** The newest of each, and the newest of three days before. For the market also those of its sectors, of the coins and of the names that moved. */
  readings: readonly ReadingRow[];
  before: readonly ReadingRow[];
  stories: readonly StoryRow[];
  insiders: readonly InsiderRow[];
  events: readonly EventRow[];
  macro: readonly MacroRow[];
  moods: readonly MoodRow[];
  findings: readonly FindingRow[];
  /** Names that hang together with this one, with their overall reading. */
  connected: readonly { symbol: string; how: string; reading: ReadingRow }[];
  held: readonly { symbol: string; as: Holding }[];
  /** How a symbol's name is written, for the market's sheet. */
  names: ReadonlyMap<string, string>;
  /** Which source each event and each figure or day of the economy came from that a reading or a finding rests on: all of them, also those there is no room for. */
  sources: ReadonlyMap<string, string>;
}

const READINGS: Record<string, string> = {
  overall: 'overall reading', news: 'news sentiment', momentum: 'news momentum', insiders: 'insider confidence', events: 'event outlook', reaction: 'market reaction', sector: 'sector sentiment',
  macro: 'exposure to the economy', risk: 'emerging risk', opportunity: 'opportunity', confidence: 'amount of evidence',
};
/** The same as a sentence begins with it. */
const CALLED: Record<string, string> = {
  overall: 'The overall reading', news: 'News sentiment', momentum: 'News momentum', insiders: 'Insider confidence', events: 'The event outlook', reaction: 'The market reaction', sector: 'Sector sentiment', macro: 'Exposure to the economy', risk: 'Emerging risk', opportunity: 'The opportunity reading', confidence: 'The amount of evidence',
};
const ORDER = Object.keys(READINGS), SIGNED = new Set(['overall', 'news', 'insiders', 'events', 'reaction', 'sector']), LEVELS = ['low', 'moderate', 'elevated', 'high', 'critical'];
/** What a kind of event is. The checker takes these words as said, so each says no more than its kind does. */
const EVENTS: Record<string, string> = {
  earnings: 'results published', guidance_up: 'forecast raised', guidance_down: 'forecast cut', profit_warning: 'a profit warning', dividend: 'a dividend', dividend_cut: 'a dividend cut', buyback: 'a share buyback', share_issue: 'an issue of new shares',
  deal: 'a deal between companies', contract: 'a contract', launch: 'a launch', appointment: 'an appointment at the top', departure: 'a departure at the top', investigation: 'an investigation', lawsuit: 'a lawsuit', bankruptcy: 'a bankruptcy',
  restructuring: 'a restructuring', layoffs: 'job cuts', supply: 'supply trouble', cyber: 'a cyber attack', accounting: 'accounts in question', delisting: 'a possible delisting', approval: "a regulator's decision", recall: 'a recall', upgrade: 'a network upgrade',
  hack: 'a hack', unlock: 'coins released',
};
/** An event that can touch something, as the subject of a sentence, and what it can touch. The others have no such sentence. */
const THE: Record<string, string> = {
  earnings: 'the results', guidance_up: 'the raised forecast', guidance_down: 'the forecast cut', profit_warning: 'the profit warning', dividend: 'the dividend', dividend_cut: 'the dividend cut', buyback: 'the share buyback', share_issue: 'the issue of new shares', deal: 'the deal', contract: 'the contract',
  launch: 'the launch', departure: 'the departure at the top', investigation: 'the investigation', lawsuit: 'the lawsuit', bankruptcy: 'the bankruptcy', layoffs: 'the job cuts', supply: 'the supply trouble', cyber: 'the cyber attack', accounting: 'the question about its accounts', approval: "the regulator's decision", recall: 'the recall', hack: 'the hack',
};
const GOES_WITH: Record<string, readonly Touch[]> = {
  earnings: ['sales', 'margins', 'costs', 'demand'], guidance_up: ['sales', 'margins', 'demand'], guidance_down: ['sales', 'margins', 'demand'], profit_warning: ['sales', 'margins', 'costs', 'demand'], dividend: ['trust'], dividend_cut: ['trust'], buyback: ['trust'], share_issue: ['trust'], deal: ['sales', 'cash'], contract: ['sales', 'demand'],
  launch: ['sales', 'demand'], departure: ['trust'], investigation: ['trust', 'costs', 'cash'], lawsuit: ['trust', 'costs', 'cash'], bankruptcy: ['cash', 'trust'], layoffs: ['trust'], supply: ['sales', 'costs'], cyber: ['trust', 'costs'], accounting: ['trust'], approval: ['sales', 'demand'], recall: ['sales', 'costs', 'trust'], hack: ['trust', 'demand'],
};
const eventWords = (type: string | null): string => (type !== null && Object.hasOwn(EVENTS, type) ? EVENTS[type]! : 'something of another kind');
const forWhom = (direction: number | null): string => (direction === 1 ? ', good for it' : direction === -1 ? ', bad for it' : '');
const STANDINGS = ['of unknown standing', 'small', 'well known', 'among the main ones'];
const ROLES: Record<string, string> = { ceo: 'The chief executive (CEO)', cfo: 'The chief financial officer (CFO)', officer: 'An officer', director: 'A director', owner: 'A large shareholder', other: 'An insider' };
const HOW: Record<string, string> = { competitor: 'a competitor', supplier: 'a supplier', customer: 'a customer', same_sector: 'in the same sector' };

const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (v: number): string => { const n = Math.round(v) || 0; return `${n > 0 ? '+' : ''}${n}`; };
/** The app's own minus. The model's lines keep the plain one. */
const minus = (s: string): string => s.replace(/(?<![\w.,])-(?=\d)/g, '\u2212');
const day = (at: string): string => longDate(at.length === 10 ? at : londonDate(new Date(at).toISOString()));
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** A site that still says http is asked for over https, or its link would be refused. */
const https = (url: string): string | null => { const safe = url.replace(/^http:/, 'https:'); return safe.startsWith('https://') && URL.canParse(safe) ? safe : null; };
/** "+3.1% in 12 months": a change has its sign, a level hasn't. */
const figure = (value: string, unit: string): string => { const [, share, rest] = /^(percent)?(.*)$/.exec(unit)!, n = value.replace('-', ''); return `${value.startsWith('-') ? '-' : rest ? '+' : ''}${n}${share ? `%${rest}` : rest ? ` ${rest}` : ''}`; };
const list = (json: string): unknown[] => { const got: unknown = JSON.parse(json); return Array.isArray(got) ? got : []; };
const words = (v: unknown, max = 160): string => cleanText(typeof v === 'string' ? v : '', max);
/** Alpaca's prices reach a model as words only, so that no price can be worked back from a sheet: which way, never by how much. The figures stand on the Owner's screens. */
const NEVER = /^Its usual day:/;
const moveInWords = (text: string): string => {
  const way = (sign: string, n: string): string => (Number(n) < 0.5 ? 'hardly moved' : sign === '+' ? 'rose' : 'fell');
  return text.replace(/\bis ([+\u2212-])(\d+(?:\.\d+)?)%/g, (_, sign: string, n: string) => way(sign, n)).replace(/([+\u2212-]|\b(?=0(?:\.0)?%))(\d+(?:\.\d+)?)%/g, (_, sign: string, n: string) => way(sign, n));
};
/** The day, with its year, stands beside the move that is counted from it: that is how it is told. */
const sinceThen = (parts: string[], asOf: string): string[] => {
  const day = parts.map(p => /^Since: .+, (\d{1,2} [A-Z][a-z]+)( \d{4})?$/.exec(p)).find(Boolean);
  return day ? parts.map(p => p.replace(/^Its price since: /, `Its price since ${day[1]!}${day[2] ?? ` ${londonDate(asOf).slice(0, 4)}`}: `)) : parts;
};
const partsOf = (r: ReadingRow): string[] => sinceThen(list(r.parts).slice(0, 9).map(p => { const { label, value } = p as Record<string, unknown>; return `${label === 'Which way' ? 'Stories, which way' : words(label)}: ${moveInWords(words(value)).replace(/\bneither$/, 'in between')}`; }).filter(p => !NEVER.test(p)), r.as_of);

/** A reading's value as it is written, what it was three days before, and which way it went. */
function valueOf(r: ReadingRow, value: number, was?: ReadingRow): { now: string; then: string | null; way: number; unit: string } {
  const old = was?.value ?? null, of = (show: (v: number) => string, by: number, unit = '', given = value): ReturnType<typeof valueOf> => ({ now: show(given), then: old === null ? null : show(old), way: old === null ? 0 : by, unit });
  if (r.reading === 'risk' || r.reading === 'macro') {
    const now = words(r.level) || 'low', then = was?.level == null ? null : words(was.level);
    return { now, then, way: then === null ? 0 : LEVELS.indexOf(now) - LEVELS.indexOf(then), unit: '' };
  }
  const tenth = (v: number): number => Math.round(v * 10) / 10, whole = (v: number): number => Math.round(v) || 0;
  if (r.reading === 'momentum') return of(v => String(tenth(v)), tenth(value) - tenth(old ?? 0), ' times the usual');
  return SIGNED.has(r.reading) ? of(signed, whole(value) - whole(old ?? 0)) : of(v => String(whole(v)), whole(value) - whole(old ?? 0), ' of 100');
}
const WAYS: Record<string, string> = { improving: 'It is improving', deteriorating: 'It is deteriorating', mixed: 'Its evidence is mixed', stable: 'It is stable' };
const leaning = (v: number): string => (v > 0 ? 'positive' : v < 0 ? 'negative' : 'in the middle');
const called = (reading: string, of?: string): string => { const name = CALLED[reading] ?? reading; return of === undefined ? name : `${of}: ${name.charAt(0).toLowerCase()}${name.slice(1)}`; };
/** One line about a reading, as a model is shown it. `of`: whose it is, where that isn't plain. */
export function readingLine(r: ReadingRow, was?: ReadingRow, of?: string): string {
  const what = READINGS[r.reading] ?? r.reading;
  if (r.value === null) return `There is no reading of ${of === undefined ? '' : `${of}, `}${what}. ${words(r.why)}`.trim();
  const { now, then, way, unit } = valueOf(r, r.value, was), level = r.reading === 'risk' || r.reading === 'macro' ? '' : words(r.level), goes = r.direction !== null && Object.hasOwn(WAYS, r.direction) ? `. ${WAYS[r.direction]!}` : '';
  const moved = then === null ? '' : way === 0 ? '. It was the same 3 days before' : `. It ${way > 0 ? 'rose' : 'fell'} from ${then} to ${now}${unit} in 3 days`;
  return `${of === undefined ? first(what) : `${of}: ${what}`} is ${now}${unit}${SIGNED.has(r.reading) ? `, which is ${leaning(Math.round(r.value))}` : ''}${moved}${r.reading === 'confidence' ? '. It counts how much evidence there is, how fresh it is and how far it agrees' : ''}${level ? `. It counts as ${level}` : ''}${goes}. Its evidence is ${words(r.freshness)}.`;
}
/** "News sentiment is -41, which is negative." And what moved: "News sentiment fell from +12 to -41 in 3 days." */
function told(r: ReadingRow, value: number, was?: ReadingRow, of?: string): { now: string; moved: string | null } {
  const { now, then, way, unit } = valueOf(r, value, was), name = called(r.reading, of);
  return { now: `${name} is ${now}${unit}${SIGNED.has(r.reading) ? `, which is ${leaning(Math.round(value))}` : ''}.`, moved: then === null || way === 0 ? null : `${name} ${way > 0 ? 'rose' : 'fell'} from ${then} to ${now}${unit} in ${config.direction.days} days.` };
}

const MOST = { stories: 12, insiders: 8, events: 10, macro: 8, findings: 4, connected: 3, held: 15, moved: 12 };
/** Pages on one sheet, and what is read of each. The newest first: with more, an old filing would cost as much as a new one. */
const PAGES = 3, PAGE = 3500;
/** Only from these can a page's own words come (ADR-037 point 3): public documents of the United States. */
const PUBLIC = new Set(['sec', 'fed', 'bls', 'bea', 'treasury']);

/** What each kind of evidence came from. An event, and a figure or a day of the economy, says so itself. */
const EVIDENCE: Record<string, string> = { story: 'gdelt', insider: 'sec', mood: 'fear_greed', bar: 'alpaca_prices' };
/** Whether the model may see what rests on this evidence. What nobody can name the source of, it may not. A reading that it rests on is asked about for itself. */
export const mayBeShown = (evidence: unknown, register: Register, sources: ReadonlyMap<string, string>): boolean => (Array.isArray(evidence) ? evidence : []).every(e => {
  const { kind, id } = e as { kind: string; id: string }, source = kind === 'event' || kind === 'macro' ? sources.get(id) : EVIDENCE[kind];
  return kind === 'reading' || (source !== undefined && aiOf(register, source) !== 'no');
});

export function analystSheet(rows: Rows, register: Register): Built {
  const entries: Entry[] = [], nameOf = (id: string): string => register.sources.find(s => s.id === id)?.name ?? id;
  let pages = 0, planted = 0;
  const market = rows.subject === 'market', bare = market || rows.crypto, whose = (symbol: string): string => { const n = rows.names.get(symbol); return n === undefined || n === symbol ? symbol : `${symbol} (${n})`; }, it = rows.subject.split('/')[0]!;
  /** `lists`: where the model may put it. `always`: where it stands anyway. */
  const add = (item: Pick<Item, 'is' | 'says'> & Partial<Item>, ref: Ref, kind: Kind, lines: Entry['lines'], more: { always?: ListName[]; weight?: number; touches?: readonly Touch[]; touch?: (t: Touch) => string } = {}): void => {
    const { always = [], weight = 0, touches = [], touch } = more, lists = [...CHOSEN.filter(l => lines[l] !== undefined), ...(touches.length ? ['matters' as const] : [])];
    entries.push({ item: lists.length ? { ...item, lists, ...(touches.length && { touches }) } : null, refs: [ref], kind, lines, always, weight, ...(touch && { touch }) });
  };
  /** Its text when its source allows that, there is room, and it doesn't speak to whoever writes about it: then none of it is used. The market's brief, which the larger model chooses, and a coin get no page at all. */
  const page = (source: string, text: string | null): { text?: string } => {
    if (bare || text === null || aiOf(register, source) !== 'yes' || !PUBLIC.has(source) || pages >= PAGES) return {};
    const clean = cleanText(text, PAGE);
    if (speaksToAWriter(clean) || speaksToAWriter(cleanText(text.slice(PAGE), PAGE))) { planted++; return {}; }
    if (!clean) return {};
    pages++;
    return { text: clean };
  };

  const plain: { entry: Entry; value: number; reading: string }[] = [];
  const reading = (r: ReadingRow, of?: string): void => {
    const what = READINGS[r.reading];
    if (what === undefined || !mayBeShown(list(r.evidence), register, rows.sources)) return;
    const ref = (value: string): Ref => ({ label: `${of === undefined ? first(what) : `${of}, ${what}`}: ${value}`, source: 'Pentad', url: null });
    if (r.value === null) { add({ is: 'missing', says: '' }, ref('no reading'), 'gap', { gaps: readingLine(r, undefined, of) }, { always: ['gaps'] }); return; }
    const from = partsOf(r), was = rows.before.find(b => b.subject === r.subject && b.reading === r.reading && mayBeShown(list(b.evidence), register, rows.sources)), { now, moved } = told(r, r.value, was, of), { now: short, unit } = valueOf(r, r.value);
    const inferred = r.reading === 'macro', strong = SIGNED.has(r.reading) && Math.abs(r.value) >= config.direction.moved_by, open = ['elevated', 'high', 'critical'].includes(short);
    const signs = r.reading === 'risk' && from.length ? `${now} ${from.join('. ')}.` : now, detail = r.reading === 'reaction' ? `${now} ${list(r.parts).map(p => { const { label, value } = p as Record<string, unknown>; return `${words(label)}: ${words(value)}.`; }).join(' ')}` : '', line = inferred ? `${now.slice(0, -1)}, which is inferred.` : now;
    add({ is: inferred ? 'inferred' : 'worked out', says: readingLine(r, was, of), ...(from.length ? { from } : {}) }, ref(`${short}${unit}`), 'worked_out', {
      ...(r.reading !== 'confidence' && { summary: line }), ...(moved !== null && r.reading !== 'confidence' && { changed: moved }), ...(strong && (r.value > 0 ? { bull: now } : { bear: now })), ...(detail && { reaction: detail }),
      ...((r.reading === 'risk' || inferred) && open && { risks: inferred ? line : signs }), ...(r.reading === 'risk' && open && { bear: signs }), ...(r.reading === 'confidence' && r.level === 'little' && { gaps: `There is little evidence: ${short} of 100.` }),
    }, { always: [...(r.reading === 'overall' && r.subject === rows.subject ? ['summary' as const] : []), ...(r.reading === 'reaction' ? ['reaction' as const] : []), ...((r.reading === 'risk' || inferred) && open ? ['risks' as const] : []), ...(r.reading === 'risk' && open ? ['bear' as const, ...(moved?.includes(' rose ') ? ['changed' as const] : [])] : []), ...(r.reading === 'confidence' && r.level === 'little' ? ['gaps' as const] : [])], weight: r.reading === 'overall' ? 9 : r.reading === 'risk' ? 3 : 1 });
    if (strong && of === undefined && r.reading !== 'overall') plain.push({ entry: entries.at(-1)!, value: r.value, reading: r.reading });
  };
  const rank = (r: ReadingRow): number => ORDER.indexOf(r.reading), inOrder = (subject: string): ReadingRow[] => rows.readings.filter(r => r.subject === subject).sort((a, b) => rank(a) - rank(b));
  for (const r of inOrder(rows.subject)) reading(r, market ? 'The whole market' : undefined);
  if (market) {
    for (const r of inOrder('crypto')) reading(r, 'Crypto');
    for (const r of rows.readings.filter(r => r.subject.startsWith('sector:') && r.reading === 'sector' && r.value !== null)) reading(r, r.subject.slice(7));
    for (const r of rows.readings.filter(r => r.reading === 'overall' && r.value !== null && rows.names.has(r.subject)).slice(0, MOST.moved)) reading(r, whose(r.subject));
  }
  // Two readings that point different ways. Nothing is said of why.
  const [good, bad] = [plain.filter(p => p.value > 0).sort((a, b) => b.value - a.value)[0], plain.filter(p => p.value < 0).sort((a, b) => a.value - b.value)[0]];
  if (good && bad) entries.push({ item: null, refs: [...good.entry.refs, ...bad.entry.refs], kind: 'worked_out', lines: { against: `${called(good.reading)} is ${signed(good.value)} and ${called(bad.reading).replace(/^The /, 'the ').replace(/^(?=[A-Z])./, c => c.toLowerCase())} is ${signed(bad.value)}. They point different ways.` }, always: ['against'], weight: 0 });

  const of = (symbol: string): string => (market ? `${whose(symbol)}: ` : ''), start = (symbol: string, text: string): string => (market ? `${of(symbol)}${text}` : first(text));
  /** What an event or a story says: for it, against it, and what it may touch. One that is only reported says so in each part, and in one form. */
  const happened = (e: { symbol: string; type: string | null; direction: number | null; weight: number; on: string; sure: string | null; sites: string }, item: Pick<Item, 'is' | 'says'> & Partial<Item>, ref: Ref): void => {
    const what = eventWords(e.type), the = e.type === null ? undefined : THE[e.type], open = start(e.symbol, `${market ? 'r' : 'R'}eported, not confirmed: ${what}`), heavy = e.weight >= 2, side = e.direction === 1 ? 'bull' as const : e.direction === -1 ? 'bear' as const : null;
    const short = e.sure === null ? `${open}, ${e.sites}${e.on}.` : `${start(e.symbol, what)}, ${e.on}.`, whole = e.sure === null ? short : `${start(e.symbol, what)}. ${e.sure}`;
    const touch = (t: Touch): string => { const may = e.direction === 1 ? (t === 'costs' ? 'may lower costs' : `may support ${t}`) : t === 'costs' ? 'may raise costs' : `may weigh on ${t}`; return e.sure === null ? `${open}. If it is so, it ${may}.` : `${start(e.symbol, `${the!} of ${e.on}`)} ${may}.`; };
    add(item, ref, e.sure === null ? 'unconfirmed' : 'fact', { summary: whole, changed: whole, ...(side && { [side]: short }), ...(e.sure === null && { watch: `${short} No official page confirms it yet.` }) },
      { weight: e.weight, always: heavy ? [...(e.sure === null ? ['watch' as const] : ['changed' as const]), ...(side === 'bear' || (side && e.sure !== null) ? [side] : [])] : [], ...(the !== undefined && e.direction && { touches: GOES_WITH[e.type!] ?? [], touch }) });
  };
  // A thing that an official page confirms is told once, as that, and a report that the stories carry too is told with the number of their sites.
  const same = (e: EventRow, s: StoryRow): boolean => e.symbol === s.symbol && e.type === s.event_type && Math.abs(Date.parse(e.announced_at) - Date.parse(s.first_seen)) <= config.stories.same_within_hours * 3_600_000;
  const stories = aiOf(register, 'gdelt') === 'no' ? [] : rows.stories.filter(s => !rows.events.some(e => e.standing === 'confirmed' && aiOf(register, e.source) !== 'no' && same(e, s))).slice(0, MOST.stories);
  for (const e of rows.events.filter(e => aiOf(register, e.source) !== 'no' && (e.standing === 'confirmed' || !stories.some(s => same(e, s)))).slice(0, MOST.events)) {
    const what = eventWords(e.type), sure = e.standing === 'confirmed', open = aiOf(register, e.source) === 'yes' && PUBLIC.has(e.source), detail = open ? words(e.detail) : '', kept = page(e.source, e.text);
    const text = bare ? '' : [detail, kept.text].filter(Boolean).join(' ');
    happened({ ...e, on: day(e.announced_at), sure: sure ? `From an official page (${nameOf(e.source)}) of ${day(e.announced_at)}.` : null, sites: '' },
      { is: sure ? 'confirmed' : 'reported', says: `${start(e.symbol, what)}${forWhom(e.direction)}. ${sure ? `From an official page (${nameOf(e.source)})` : 'Reported, still unconfirmed'}, ${day(e.announced_at)}. Its weight is ${e.weight} of 3.`, ...(text && !speaksToAWriter(text) ? { text } : {}) },
      { label: `${of(e.symbol)}${first(what)}, ${day(e.announced_at)}`, source: nameOf(e.source), url: https(e.url) });
  }
  if (aiOf(register, 'sec') !== 'no') for (const t of rows.insiders.slice(0, MOST.insiders)) {
    const who = ROLES[t.role] ?? ROLES.other!, qty = `${quantity(parseDecimal(t.qty, 'round'))} shares`, worth = t.value_cents === null ? '' : ` for ${amount(BigInt(t.value_cents) * 10_000_000n)}`, on = ` on ${day(t.traded_on)}`;
    const did: Record<string, string> = { buy: `bought ${qty}${worth} on the open market${on}`, sale: `sold ${qty}${worth} on the open market${on}`, award: `was given ${qty} as an award${on}`, option: `used options for ${qty}${on}`, tax: `gave up ${qty} to pay tax${on}`, gift: `gave away ${qty} as a gift${on}`, private: `moved ${qty} in a private trade${on}` };
    const plan = t.kind !== 'buy' && t.kind !== 'sale' ? '' : t.planned === 1 ? ' A trading plan had set it.' : t.planned === 0 ? ' It was outside any trading plan.' : '', says = `${of(t.symbol)}${who} ${did[t.kind] ?? `reported a change of ${qty} of another kind${on}`}.${plan}`;
    add({ is: 'confirmed', says }, { label: `${of(t.symbol)}${who} ${t.kind === 'buy' ? 'bought' : t.kind === 'sale' ? 'sold' : 'reported a change'}, ${day(t.traded_on)}`, source: nameOf('sec'), url: https(t.url) }, 'fact', { summary: says, changed: says, ...(t.kind === 'buy' && { bull: says }), ...(t.kind === 'sale' && t.planned !== 1 && { bear: says }) });
  }
  for (const s of stories) {
    const what = eventWords(s.event_type), sites = plural(s.sites, 'independent site'), best = STANDINGS[s.best_standing] ? `is ${STANDINGS[s.best_standing]!}` : 'is unknown', wide = s.sites >= 3 || s.best_standing >= 2;
    const more = `It is on ${sites}; the best of them ${best}.${s.tone === null ? '' : ` Its tone is ${s.tone > 1 ? 'positive' : s.tone < -1 ? 'negative' : 'even'}.`} First seen ${day(s.first_seen)}, last seen ${day(s.last_seen)}.`;
    happened({ symbol: s.symbol, type: s.event_type, direction: s.direction, weight: Math.max(wide && s.direction ? 2 : 1, ...rows.events.filter(e => same(e, s)).map(e => e.weight)), on: `last seen ${day(s.last_seen)}`, sure: null, sites: `on ${sites}, ` }, { is: 'reported', says: `${start(s.symbol, `a story about ${what}`)}${forWhom(s.direction)}. ${more}` },
      { label: `${of(s.symbol)}${of(s.symbol) ? 's' : 'S'}tory about ${what}, ${plural(s.sites, 'site')}`, source: words(s.lead_site, 80), url: https(s.lead_url) });
  }
  for (const m of rows.macro.filter(m => aiOf(register, m.source) !== 'no').slice(0, MOST.macro)) {
    const title = releaseTitle(m), value = m.value === null ? '' : `: ${figure(m.value, words(m.unit))}`, of = periodWords(m.period) ?? day(m.at);
    const due = m.state === 'due', says = due ? `Due on ${day(m.at)}: ${title}.` : `${title}${value}, ${of}.`;
    add({ is: 'confirmed', says, ...page(m.source, m.text) }, { label: `${title}${value}, ${due ? day(m.at) : of}`, source: nameOf(m.source), url: https(m.url) }, 'fact', due ? { ahead: says } : { summary: says, changed: says });
  }
  if (aiOf(register, 'fear_greed') !== 'no') for (const m of rows.moods.slice(0, 1)) { const mood = moodWord(m.label), says = `The Fear and Greed Index for crypto is ${m.value} of 100${mood ? `, ${mood}` : ''}, on ${day(m.day)}.`; add({ is: 'confirmed', says }, { label: `Fear and Greed Index, ${m.value} of 100`, source: nameOf('fear_greed'), url: null }, 'fact', { summary: says }); }
  for (const f of rows.findings.slice(0, MOST.findings)) {
    const body = JSON.parse(f.body) as Record<string, unknown>, risk = f.kind === 'risk';
    if (!mayBeShown(body.evidence, register, rows.sources)) continue;
    // Its days ahead stay off: they are Finnhub's and FRED's as well as the offices' own, and the text of a finding doesn't say whose (docs/reports/provider-terms.md). A day the model may see has an item of its own.
    const some = (v: unknown): string => (Array.isArray(v) ? v.map(x => words(x)).filter(Boolean).join('; ') : words(v)), end = (s: string): string => s.replace(/\.$/, '');
    const from = ([['Signs', body.triggers], ['Why it matters', body.matters], ['Against it', body.against], ['Risks', body.risks], ['What would end it', body.ends]] as const).map(([k, v]) => [k, moveInWords(some(v))] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
    const name = risk ? `an open risk, ${words(f.level)}` : 'an open opportunity', line = `${start(f.subject, name)}.`, [signs, against, risks, ends] = [body.triggers, body.against, body.risks, body.ends].map(v => end(some(v))), called = risk ? 'the risk' : 'the opportunity';
    add({ is: 'worked out', says: line, ...(from.length ? { from } : {}) }, { label: `${of(f.subject)}${risk ? `risk, ${words(f.level)}` : 'opportunity'}`, source: 'Pentad', url: null }, 'worked_out', {
      summary: line, [risk ? 'bear' : 'bull']: `${line.slice(0, -1)}.${signs ? ` Signs: ${signs}.` : ''}`, ...(risk ? { risks: line } : risks && { risks: `${start(f.subject, `risks to ${called}`)}: ${risks}.` }), ...(against && { against: `${start(f.subject, `against ${called}`)}: ${against}.` }), ...(ends && { watch: `${start(f.subject, `what would end ${called}`)}: ${ends}.` }),
    }, { weight: risk ? 4 : 3, always: [risk ? 'bear' : 'bull', 'risks', 'against'] });
  }
  for (const c of rows.connected.filter(c => c.reading.value !== null && mayBeShown(list(c.reading.evidence), register, rows.sources)).slice(0, MOST.connected)) {
    const v = c.reading.value!, was = rows.before.find(b => b.subject === c.symbol && b.reading === 'overall'), says = `${whose(c.symbol)}, ${HOW[c.how] ?? 'linked to it'}, has an overall reading of ${signed(v)}. What that means for ${it} is inferred.`, moved = told(c.reading, v, was, whose(c.symbol)).moved;
    add({ is: 'inferred', says: `${says}${moved === null ? '' : ` ${moved}`}` }, { label: `${whose(c.symbol)}, overall reading: ${signed(v)}`, source: 'Pentad', url: null }, 'worked_out', { summary: says, matters: says }, { always: ['matters'] });
  }
  const spoken = new Set([...rows.events, ...rows.stories, ...rows.insiders].map(x => x.symbol).concat(rows.findings.map(f => f.subject), rows.readings.map(r => r.subject)));
  for (const h of rows.held.slice(0, MOST.held)) if (h.as !== 'no' && spoken.has(h.symbol)) entries.push({ item: null, refs: [{ label: `${market ? `${h.symbol}: h` : 'H'}eld, a ${h.as} part`, source: 'Your portfolio', url: null }], kind: 'fact', lines: { portfolio: `You hold ${market ? whose(h.symbol) : it}. It is a ${h.as} part of your portfolio.` }, always: ['portfolio'], weight: 0 });
  // What weighs most against it stands in the summary too, right behind the overall reading.
  const worst = entries.filter(e => e.always.includes('bear') && e.weight >= 2).sort((a, b) => b.weight - a.weight)[0];
  if (worst) worst.always = [...worst.always, 'summary'];
  const { subject, name, crypto, asOf } = rows;
  return { about: { subject, name: words(name, 80), about: market ? 'the market' : crypto ? 'a coin' : 'a company', as_of: asOf }, entries: entries.map(e => ({ ...e, refs: e.refs.map(r => ({ ...r, label: minus(r.label) })), lines: Object.fromEntries(Object.entries(e.lines).map(([l, text]) => [l, minus(text)])) })), planted };
}

/** Two sheets that say the same have the same hash: the time is left out, or none would ever be the same, and so are figures that only the reader sees. */
export const analystHash = ({ about: { subject, name, about }, entries }: Built): Promise<string> => hashOf([subject, name, about, entries.map(e => e.item ?? e.lines)]);
/** The sheet as it is asked about, and which entry each id means. The ids are made anew for each question, so that no page can name one. */
export async function numbered({ about, entries }: Built, hash: string): Promise<{ sheet: Sheet; byId: Map<string, Entry> }> {
  const byId = new Map<string, Entry>(), items: Item[] = [];
  for (const [k, e] of entries.entries()) {
    if (!e.item) continue;
    const long = await hashOf([hash, about.as_of, k]), id = [6, 10, long.length].map(n => long.slice(0, n)).find(x => !byId.has(x))!;
    byId.set(id, e); items.push({ id, ...e.item });
  }
  return { sheet: { ...about, items }, byId };
}
/** Whether there is anything to write about. Gaps, what is due and how much a name depends on the economy are no reason to ask. */
export const saysSomething = (rows: Rows, { entries }: Built): boolean => entries.some(e => e.item !== null && e.item.is !== 'inferred' && (e.lines.changed !== undefined || e.lines.bull !== undefined || e.lines.bear !== undefined)) || rows.readings.some(r => r.reading === 'overall' && r.value !== null);
