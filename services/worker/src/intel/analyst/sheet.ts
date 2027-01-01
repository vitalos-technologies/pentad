// What the analyst is shown (docs/36-intelligence.md section 5): numbered items, each one line that code wrote from a stored row. Only an
// official source's page may stand beside its line, as data. A headline never can: no row of the engine holds one (INT-011). Whether a
// source may get here at all is the register's to say (INT-010). Pure: the rows and the register are handed in.
import { londonDate } from '@pentad/core/days';
import { cleanText, speaksToAWriter } from '../../agents/clean.ts';
import { longDate } from '../../agents/facts.ts';
import { hashOf } from '../../agents/build.ts';
import { amount, quantity } from '../../agents/values.ts';
import { parseDecimal } from '@pentad/core/decimal';

/** What stands behind an item. `said before`: a statement of the last report, which proves nothing. */
export type Standing = 'confirmed' | 'reported' | 'worked out' | 'inferred' | 'missing' | 'said before';
export interface Item { id: string; is: Standing; says: string; /** What a reading was worked out from. */ from?: string[]; /** An official page's own words. */ text?: string }
export interface Sheet { subject: string; name: string; about: 'a company' | 'a coin' | 'the market'; as_of: string; items: Item[] }
/** What the Owner sees of an item under a statement. It never goes to the model. */
export interface Ref { label: string; source: string; url: string | null }
export interface Built { sheet: Sheet; refs: Record<string, Ref>; /** Pages left off because they tell a writer what to say. */ planted: number }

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
export interface MacroRow { id: string; period: string; value: string | null; unit: string | null; title: string; state: string; source: string; url: string; at: string; text: string | null }
export interface MoodRow { id: string; name: string; day: string; value: number; label: string }
export interface FindingRow { id: string; kind: string; subject: string; level: string; /** JSON: changed, matters, triggers, against, ahead, risks, ends. */ body: string }
export type Holding = 'no' | 'small' | 'middling' | 'large';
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
  /** What the last report said had changed. */
  said: readonly string[];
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
const ORDER = Object.keys(READINGS), SIGNED = new Set(['overall', 'news', 'insiders', 'events', 'reaction', 'sector']), LEVELS = ['low', 'moderate', 'elevated', 'high', 'critical'];
/** What a kind of event is. The checker takes these words as said, so each says no more than its kind does. */
const EVENTS: Record<string, string> = {
  earnings: 'results published', guidance_up: 'guidance raised', guidance_down: 'guidance lowered', profit_warning: 'a profit warning', dividend: 'a dividend', dividend_cut: 'a dividend cut', buyback: 'a share buyback', share_issue: 'an issue of new shares',
  deal: 'a deal between companies', contract: 'a contract', launch: 'a launch', appointment: 'an appointment at the top', departure: 'a departure at the top', investigation: 'an investigation', lawsuit: 'a lawsuit', bankruptcy: 'a bankruptcy',
  restructuring: 'a restructuring', layoffs: 'job cuts', supply: 'supply trouble', cyber: 'a cyber attack', accounting: 'accounts in question', delisting: 'a possible delisting', approval: "a regulator's decision", recall: 'a recall', upgrade: 'a network upgrade',
  hack: 'a hack', unlock: 'coins released',
};
const eventWords = (type: string | null): string => (type !== null && Object.hasOwn(EVENTS, type) ? EVENTS[type]! : 'something of another kind');
const forWhom = (direction: number | null): string => (direction === 1 ? ', good for it' : direction === -1 ? ', bad for it' : '');
const STANDINGS = ['of unknown standing', 'small', 'well known', 'among the main ones'];
const ROLES: Record<string, string> = { ceo: 'The chief executive (CEO)', cfo: 'The chief financial officer (CFO)', officer: 'An officer', director: 'A director', owner: 'A large shareholder', other: 'An insider' };
const HOW: Record<string, string> = { competitor: 'a competitor', supplier: 'a supplier', customer: 'a customer', same_sector: 'in the same sector' };

const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const signed = (v: number): string => { const n = Math.round(v) || 0; return `${n > 0 ? '+' : ''}${n}`; };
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

/** A reading's value as it is written, and how it moved since `was`. */
function valueOf(r: ReadingRow, value: number, was?: ReadingRow): { now: string; moved: string } {
  const said = (now: string, then: string | null, moved: number, to = now): string => (then === null ? now : moved === 0 ? `${now}. It was the same 3 days before` : `${now}. It ${moved > 0 ? 'rose' : 'fell'} from ${then} to ${to} in 3 days`);
  const old = was?.value ?? null, whole = (v: number): number => Math.round(v) || 0;
  if (r.reading === 'risk' || r.reading === 'macro') {
    const now = words(r.level) || 'low', then = was?.level == null ? null : words(was.level);
    return { now, moved: said(now, then, then === null ? 0 : LEVELS.indexOf(now) - LEVELS.indexOf(then)) };
  }
  if (r.reading === 'momentum') {
    const v = Math.round(value * 10) / 10, then = old === null ? null : Math.round(old * 10) / 10, now = `${v} times the usual`;
    return { now, moved: said(now, then === null ? null : String(then), then === null ? 0 : v - then) };
  }
  const v = whole(value), then = old === null ? null : whole(old), by = then === null ? 0 : v - then;
  if (SIGNED.has(r.reading)) return { now: signed(v), moved: `${signed(v)}, which is ${v > 0 ? 'positive' : v < 0 ? 'negative' : 'in the middle'}${then === null ? '' : said('', signed(then), by, signed(v))}` };
  return { now: `${v} of 100`, moved: `${said(`${v} of 100`, then === null ? null : String(then), by)}${r.reading === 'confidence' ? '. It counts how much evidence there is, how fresh it is and how far it agrees' : ''}` };
}
/** One line about a reading. `of`: whose it is, where that isn't plain. A risk that rose is worse, and the words for the two must not be taken for each other. */
export function readingLine(r: ReadingRow, was?: ReadingRow, of?: string, inferred = ''): string {
  const what = READINGS[r.reading] ?? r.reading;
  if (r.value === null) return `There is no reading of ${of === undefined ? '' : `${of}, `}${what}. ${words(r.why)}`.trim();
  const level = r.reading === 'risk' || r.reading === 'macro' ? '' : words(r.level), way = r.direction !== null && Object.hasOwn(WAYS, r.direction) ? `. ${WAYS[r.direction]!}` : '';
  return `${of === undefined ? first(what) : `${of}: ${what}`} is ${valueOf(r, r.value, was).moved}${level ? `. It counts as ${level}` : ''}${way}. Its evidence is ${words(r.freshness)}${inferred}.`;
}
const WAYS: Record<string, string> = { improving: 'It is improving', deteriorating: 'It is deteriorating', mixed: 'Its evidence is mixed', stable: 'It is stable' };

const MOST = { stories: 12, insiders: 8, events: 10, macro: 8, findings: 4, connected: 3, said: 3, held: 15, moved: 12 };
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
  const items: Item[] = [], refs: Record<string, Ref> = {}, counts = new Map<string, number>(), nameOf = (id: string): string => register.sources.find(s => s.id === id)?.name ?? id;
  let pages = 0, planted = 0;
  const add = (letter: string, item: Omit<Item, 'id'>, ref: Ref): void => { const n = (counts.get(letter) ?? 0) + 1, id = `${letter}${n}`; counts.set(letter, n); items.push({ id, ...item }); refs[id] = ref; };
  const market = rows.subject === 'market', whose = (symbol: string): string => { const n = rows.names.get(symbol); return n === undefined || n === symbol ? symbol : `${symbol} (${n})`; };
  /** Its text when its source allows that, there is room, and it doesn't speak to whoever writes about it: then none of it is used. */
  const page = (source: string, text: string | null): { text?: string } => {
    if (text === null || aiOf(register, source) !== 'yes' || !PUBLIC.has(source) || pages >= PAGES) return {};
    const clean = cleanText(text, PAGE);
    if (speaksToAWriter(clean) || speaksToAWriter(cleanText(text.slice(PAGE), PAGE))) { planted++; return {}; }
    if (!clean) return {};
    pages++;
    return { text: clean };
  };

  const reading = (r: ReadingRow, letter: string, of?: string, inferred?: string): void => {
    const what = READINGS[r.reading];
    if (what === undefined || !mayBeShown(list(r.evidence), register, rows.sources)) return;
    const ref = (value: string): Ref => ({ label: `${of === undefined ? first(what) : `${of}, ${what}`}: ${value}`, source: 'Pentad', url: null });
    if (r.value === null) { add('G', { is: 'missing', says: readingLine(r, undefined, of) }, ref('no reading')); return; }
    const from = partsOf(r), was = rows.before.find(b => b.subject === r.subject && b.reading === r.reading && mayBeShown(list(b.evidence), register, rows.sources));
    add(letter, { is: inferred !== undefined || r.reading === 'macro' ? 'inferred' : 'worked out', says: readingLine(r, was, of, inferred), ...(from.length ? { from } : {}) }, ref(valueOf(r, r.value).now));
  };
  const rank = (r: ReadingRow): number => ORDER.indexOf(r.reading);
  if (!market) for (const r of [...rows.readings].filter(r => r.subject === rows.subject).sort((a, b) => rank(a) - rank(b))) reading(r, 'R');
  else {
    for (const r of [...rows.readings].filter(r => r.subject === 'market').sort((a, b) => rank(a) - rank(b))) reading(r, 'R', 'The whole market');
    for (const r of [...rows.readings].filter(r => r.subject === 'crypto').sort((a, b) => rank(a) - rank(b))) reading(r, 'R', 'Crypto');
    for (const r of rows.readings.filter(r => r.subject.startsWith('sector:') && r.reading === 'sector' && r.value !== null)) reading(r, 'R', r.subject.slice(7));
    for (const r of rows.readings.filter(r => r.reading === 'overall' && r.value !== null && rows.names.has(r.subject)).slice(0, MOST.moved)) reading(r, 'N', whose(r.subject));
  }

  const of = (symbol: string): string => (market ? `${whose(symbol)}: ` : '');
  for (const e of rows.events.filter(e => aiOf(register, e.source) !== 'no').slice(0, MOST.events)) {
    const what = eventWords(e.type), sure = e.standing === 'confirmed', open = aiOf(register, e.source) === 'yes' && PUBLIC.has(e.source), detail = open ? words(e.detail) : '', kept = page(e.source, e.text);
    const text = [detail, kept.text].filter(Boolean).join(' ');
    add('E', { is: sure ? 'confirmed' : 'reported', says: `${of(e.symbol)}${of(e.symbol) ? what : first(what)}${forWhom(e.direction)}. ${sure ? `From an official page (${nameOf(e.source)})` : 'Reported, still unconfirmed'}, ${day(e.announced_at)}. Its weight is ${e.weight} of 3.`, ...(text && !speaksToAWriter(text) ? { text } : {}) },
      { label: `${of(e.symbol)}${first(what)}, ${day(e.announced_at)}`, source: nameOf(e.source), url: https(e.url) });
  }
  if (aiOf(register, 'sec') !== 'no') for (const t of rows.insiders.slice(0, MOST.insiders)) {
    const who = ROLES[t.role] ?? ROLES.other!, qty = `${quantity(parseDecimal(t.qty, 'round'))} shares`, worth = t.value_cents === null ? '' : ` for ${amount(BigInt(t.value_cents) * 10_000_000n)}`, on = ` on ${day(t.traded_on)}`;
    const did: Record<string, string> = { buy: `bought ${qty}${worth} on the open market${on}`, sale: `sold ${qty}${worth} on the open market${on}`, award: `was given ${qty} as an award${on}`, option: `used options for ${qty}${on}`, tax: `gave up ${qty} to pay tax${on}`, gift: `gave away ${qty} as a gift${on}`, private: `moved ${qty} in a private trade${on}` };
    const says = did[t.kind] ?? `reported a change of ${qty} of another kind${on}`, plan = t.kind !== 'buy' && t.kind !== 'sale' ? '' : t.planned === 1 ? ' A trading plan had set it.' : t.planned === 0 ? ' It was outside any trading plan.' : '';
    add('I', { is: 'confirmed', says: `${of(t.symbol)}${who} ${says}.${plan}` }, { label: `${of(t.symbol)}${who} ${t.kind === 'buy' ? 'bought' : t.kind === 'sale' ? 'sold' : 'reported a change'}, ${day(t.traded_on)}`, source: nameOf('sec'), url: https(t.url) });
  }
  if (aiOf(register, 'gdelt') !== 'no') for (const s of rows.stories.slice(0, MOST.stories)) {
    const what = eventWords(s.event_type);
    add('S', { is: 'reported', says: `${of(s.symbol)}${of(s.symbol) ? 'a story' : 'A story'} about ${what}${forWhom(s.direction)}, on ${plural(s.sites, 'independent site')}; the best of them ${STANDINGS[s.best_standing] ? `is ${STANDINGS[s.best_standing]!}` : 'is unknown'}.${s.tone === null ? '' : ` Its tone is ${s.tone > 1 ? 'positive' : s.tone < -1 ? 'negative' : 'even'}.`} First seen ${day(s.first_seen)}, last seen ${day(s.last_seen)}.` },
      { label: `${of(s.symbol)}${of(s.symbol) ? 's' : 'S'}tory about ${what}, ${plural(s.sites, 'site')}`, source: words(s.lead_site, 80), url: https(s.lead_url) });
  }
  for (const m of rows.macro.filter(m => aiOf(register, m.source) !== 'no').slice(0, MOST.macro)) {
    const title = words(m.title), value = m.value === null ? '' : `: ${figure(m.value, words(m.unit))}`, of = /^\d{4}-\d\d$/.test(m.period) ? longDate(`${m.period}-01`).replace(/^1 /, '') : /^\d{4}-\d\d-\d\d$/.test(m.period) ? longDate(m.period) : words(m.period);
    if (speaksToAWriter(title)) { planted++; continue; }
    add('M', { is: 'confirmed', says: m.state === 'due' ? `Due on ${day(m.at)}: ${title}.` : `${title}${value}, ${of}.`, ...page(m.source, m.text) }, { label: `${title}${value}, ${m.state === 'due' ? day(m.at) : of}`, source: nameOf(m.source), url: https(m.url) });
  }
  if (aiOf(register, 'fear_greed') !== 'no') for (const m of rows.moods.slice(0, 1)) add('M', { is: 'confirmed', says: `The Fear and Greed Index for crypto is ${m.value} of 100, ${words(m.label)}, on ${day(m.day)}.` }, { label: `Fear and Greed Index, ${m.value} of 100`, source: nameOf('fear_greed'), url: null });
  for (const f of rows.findings.slice(0, MOST.findings)) {
    const body = JSON.parse(f.body) as Record<string, unknown>;
    if (!mayBeShown(body.evidence, register, rows.sources)) continue;
    // Its days ahead stay off: they are Finnhub's and FRED's as well as the offices' own, and the text of a finding doesn't say whose (docs/reports/provider-terms.md). A day the model may see has an item of its own.
    const some = (v: unknown): string => moveInWords(Array.isArray(v) ? v.map(x => words(x)).filter(Boolean).join('; ') : words(v));
    const from = ([['Signs', body.triggers], ['Why it matters', body.matters], ['Against it', body.against], ['Risks', body.risks], ['What would end it', body.ends]] as const).map(([k, v]) => [k, some(v)] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
    add('F', { is: 'worked out', says: `${of(f.subject)}${of(f.subject) ? 'an' : 'An'} open ${f.kind === 'risk' ? `risk, ${words(f.level)}` : 'opportunity'}.`, ...(from.length ? { from } : {}) }, { label: `${of(f.subject)}${f.kind === 'risk' ? `risk, ${words(f.level)}` : 'opportunity'}`, source: 'Pentad', url: null });
  }
  for (const c of rows.connected.filter(c => c.reading.value !== null).slice(0, MOST.connected)) reading(c.reading, 'C', whose(c.symbol), `. It is ${HOW[c.how] ?? 'linked'}; what that means for this name is inferred`);
  for (const h of rows.held.slice(0, MOST.held)) add('H', { is: 'confirmed', says: h.as === 'no' ? 'The Owner does not hold this name.' : `The Owner holds ${market ? whose(h.symbol) : 'this name'}. It is a ${h.as} part of the portfolio.` }, { label: h.as === 'no' ? 'Not held' : `${market ? `${h.symbol}: h` : 'H'}eld, a ${h.as} part`, source: 'Your portfolio', url: null });
  for (const s of rows.said.slice(0, MOST.said)) add('B', { is: 'said before', says: words(s) }, { label: 'The last report', source: 'Pentad', url: null });
  const { subject, name, crypto, asOf } = rows;
  return { sheet: { subject, name: words(name, 80), about: market ? 'the market' : crypto ? 'a coin' : 'a company', as_of: asOf, items }, refs, planted };
}

/** Two sheets that say the same have the same hash: the time is left out, or none would ever be the same. What the last report said is no evidence either. */
export const analystHash = (s: Sheet): Promise<string> => hashOf([s.subject, s.name, s.about, s.items.filter(i => i.is !== 'said before')]);
/** Whether there is anything to write about. Gaps, what is due and how much a name depends on the economy are no reason to ask. */
export const saysSomething = (s: Sheet): boolean => s.items.some(i => /^[EISFN]/.test(i.id) || (i.id.startsWith('R') && /overall reading is/i.test(i.says)));
