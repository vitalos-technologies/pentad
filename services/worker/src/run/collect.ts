// The collect steps of the daily run (docs/20-architecture.md section 2). Each fetches, stores and says what is missing. Each can
// be repeated: what is already stored is not stored twice.
import economy from '../../../../config/economic-events.json';
import { ukClock } from '@pentad/core/format';
import { AlpacaNews, AlpacaPrices } from '../providers/alpaca.ts';
import { ProviderClient, hashOf } from '../providers/client.ts';
import { FinnhubEvents, FinnhubNews } from '../providers/finnhub.ts';
import { FredReleases } from '../providers/fred.ts';
import { ProviderReference } from '../providers/reference.ts';
import { EVENT_DAYS, FORMS, REPORTS, SecFacts, isEvent } from '../providers/sec.ts';
import { SPLIT_KINDS } from '../providers/splits.ts';
import { fromNewYork } from '../providers/zones.ts';
import type { Bar, FilingList, NewsItem, PriceChange, Stored } from '../providers/types.ts';
import { addBars, addHistory, barsAsOf, finalAt, type StoredBar } from '../storage/bars.ts';
import { addCoinFigures, addEarnings, addFacts, addFilingRead, addFilings, addRecommendations, addReleases, companyIds, eventFilingsAsOf, factsAsOf, filingNews, filingsAsOf, nextEarningsAsOf, releasesHeard, surpriseFacts } from '../storage/company.ts';
import { sameAnswerFor } from '../storage/raw.ts';
import { addNews, headlineKey, newsAsOf } from '../storage/news.ts';
import { addEvents } from '../storage/events.ts';
import { addSplits } from '../storage/splits.ts';
import { MOVED, NO_BAR, NO_PRICE, ONE_EXCHANGE } from './tries.ts';
import { LONGEST_STOP_MS } from './record.ts';
import { COIN_DAYS, SHARE_SESSIONS, bigMoves, gaps, historiesDue, notAdjusted, utcDays, type Move } from './history.ts';

const DAY = 86_400_000;
const MINUTE = 60_000;
export const addDays = (date: string, days: number): string => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

/** What a step gives back besides its own answer. `dropped` counts names or rows left out, `note` says which and why. */
export interface Outcome<T = null> { value: T; items: number; dropped: number; note: string | null }
export const few = (names: readonly string[]): string => (names.length > 12 ? `${names.slice(0, 12).join(', ')} and ${names.length - 12} more` : names.join(', '));
const notes = (...parts: (string | false)[]): string | null => parts.filter(Boolean).join('; ') || null;

export interface Collect { db: D1Database; client: ProviderClient; now: () => number }

export interface Market {
  /** Today's US session, or null when the market is closed. */
  usSession: string | null;
  usClosesAt: string | null;
  /** The last 500 sessions up to today, oldest first. */
  sessions: string[];
  /** The last UTC day that is over: a coin's session. */
  coinSession: string;
}
/** DAT-015. New York's date is London's when the run starts in the evening. */
export async function calendar({ client, now }: Collect, londonDate: string): Promise<Outcome<Market>> {
  const got = await new AlpacaPrices(client).sessions(addDays(londonDate, -760), londonDate);
  const sessions = got.rows.filter(s => s.date <= londonDate).sort((a, b) => (a.date < b.date ? -1 : 1));
  const today = sessions.find(s => s.date === londonDate);
  if (!got.complete || !sessions.length) throw new Error('the market calendar could not be read');
  return { value: { usSession: today?.date ?? null, usClosesAt: today?.closesAt ?? null, sessions: sessions.slice(-SHARE_SESSIONS).map(s => s.date), coinSession: new Date(now() - DAY).toISOString().slice(0, 10) }, items: sessions.length, dropped: 0, note: today ? null : 'the US market is closed today' };
}

/** The free plan's consolidated feed leaves out the last 15 minutes (DAT-011). */
const delayed = (now: number): string => new Date(now - 16 * MINUTE).toISOString();
/** The closing price is in the feed by then: asked earlier, today's bar can come without it. */
export const pricesReadyAt = (closesAt: string): string => new Date(Date.parse(closesAt) + 20 * MINUTE).toISOString();
const RECENT = 10;

export interface Priced { /** Names with no bar for the session. */ missing: string[]; /** Those of them that had none the session before either, by a whole answer of today: halted, most likely. */ quiet: string[]; /** Names whose whole history has to be fetched before anything of theirs is stored. */ due: string[]; /** Shares whose price moved too far today to be believed this evening. */ moved: Move[] }

/**
 * Stores the days that are new. A day already stored whose close now differs means the past was adjusted: that name is held
 * back until its whole history is in, because old and new prices side by side would be wrong. If the step runs again, or the
 * history fails, the difference is still there to be seen.
 */
async function storeNew(db: D1Database, symbols: readonly string[], fresh: readonly (Bar & Stored)[], held: readonly StoredBar[], session: string, hold: readonly string[] = []): Promise<{ due: string[]; lost: number }> {
  // A bar fetched before its day was over was not the last word on it: it is neither a known day nor a changed past.
  const final = held.filter(b => b.fetchedAt >= finalAt(b));
  const due = historiesDue(symbols, held, fresh.filter(b => final.some(h => h.symbol === b.symbol && h.sessionDate === b.sessionDate)), [], session);
  const back = new Set([...due, ...hold]), known = new Map(final.map(b => [`${b.symbol} ${b.sessionDate}`, b.source]));
  // One exchange's bar gives way to the consolidated one, never the other way round.
  const wanted = (b: Bar): boolean => { const has = known.get(`${b.symbol} ${b.sessionDate}`); return has === undefined || (has === 'iex' && b.source === 'sip'); };
  const added = await addBars(db, fresh.filter(b => !back.has(b.symbol) && wanted(b)));
  return { due, lost: added.lost };
}

/**
 * One try at the shares' bars. `feed` 'iex' is the fall back for names the consolidated feed has no bar for. `hold` are names
 * with a price change: nothing of theirs is stored before their history.
 */
export async function sharePrices({ db, client, now }: Collect, symbols: readonly string[], market: Market, feed: 'sip' | 'iex', hold: readonly string[] = []): Promise<Outcome<Priced>> {
  const days = market.sessions.slice(-RECENT), session = days.at(-1)!;
  const held = await barsAsOf(db, symbols, days[0]!, session, new Date(now()).toISOString());
  const got = await new AlpacaPrices(client).shares(symbols, feed === 'sip' ? days[0]! : session, delayed(now()), feed);
  // The provider's own days side by side; where it sent only today's, the stored day before. A name held back is judged with its history.
  const sent = new Set(got.rows.map(b => `${b.symbol} ${b.sessionDate}`));
  const moved = bigMoves([...held.filter(b => b.sessionDate < session && !sent.has(`${b.symbol} ${b.sessionDate}`)), ...got.rows], session).filter(m => !hold.includes(m.symbol));
  const { due, lost } = await storeNew(db, symbols, got.rows, held, session, [...hold, ...moved.map(m => m.symbol)]);
  const have = new Set([...held.filter(b => b.fetchedAt >= finalAt(b)), ...got.rows].filter(b => b.sessionDate === session).map(b => b.symbol));
  // On the last try a name held back has no price either: no history will come after this one.
  const missing = symbols.filter(s => !have.has(s) || (feed === 'iex' && due.includes(s)));
  // Today's answer covers the days before too: a day that only came late yesterday is in it, and a name that has it is not quiet.
  const before = days.at(-2), traded = new Set([...held, ...got.rows].filter(b => b.sessionDate === before).map(b => b.symbol));
  const quiet = before !== undefined && got.complete && got.bad === 0 ? missing.filter(s => !traded.has(s)) : [];
  return { value: { missing, quiet, due, moved }, items: symbols.length - missing.length - moved.length, dropped: missing.length + moved.length + got.bad + lost, note: notes(moved.length > 0 && `${MOVED}: ${few(moved.map(m => `${m.symbol} (${m.pct}%)`))}`, missing.length > 0 && `${NO_BAR} ${session}: ${few(missing)}`, got.bad > 0 && `${got.bad} bad rows`, lost > 0 && `${lost} rows not stored`) };
}

export async function coinDays({ db, client, now }: Collect, symbols: readonly string[], session: string): Promise<Outcome<Priced>> {
  const from = addDays(session, 1 - RECENT);
  const held = await barsAsOf(db, symbols, from, session, new Date(now()).toISOString());
  const got = await new AlpacaPrices(client).coins(symbols, from, session);
  const { due, lost } = await storeNew(db, symbols, got.rows, held, session);
  const have = new Set([...held.filter(b => b.fetchedAt >= finalAt(b)), ...got.rows].filter(b => b.sessionDate === session).map(b => b.symbol));
  const missing = symbols.filter(s => !have.has(s));
  return { value: { missing, quiet: [], due, moved: [] }, items: symbols.length - missing.length, dropped: missing.length + got.bad + lost, note: notes(missing.length > 0 && `${NO_BAR} ${session}: ${few(missing)}`, got.bad > 0 && `${got.bad} bad rows`) };
}

/** After these a share trades under another name, or not at all. */
const GONE = ['renamed', 'cash_merger', 'stock_merger', 'stock_and_cash_merger'];
/** Why a share has no price any more, in words for the Owner. */
export const goneTitle = ({ symbol, to }: Pick<PriceChange, 'symbol' | 'to'>): string => (to === undefined ? `${symbol} was taken over` : `${symbol} is called ${to} now`);

/** Names with a split, dividend or the like whose ex-date has come (DAT-013). Alpaca lists them by a later date, and late. */
export async function priceChanges({ db, client, now }: Collect, symbols: readonly string[], market: Market): Promise<Outcome<{ due: string[]; changes: PriceChange[]; gone: PriceChange[] }>> {
  const session = market.sessions.at(-1)!;
  const got = await new AlpacaPrices(client).changes(symbols, addDays(session, -30), addDays(session, 120));
  const at = new Date(now()).toISOString();
  const held = await barsAsOf(db, symbols, addDays(session, -45), session, at);
  // A name Alpaca refused says nothing of its splits: what is stored of them stays.
  const answered = symbols.filter(s => !got.unknown.includes(s)), { unclear } = await addSplits(db, answered, got, session, at);
  const { unclear: events } = await addEvents(db, answered, got, session, at);
  const gone = got.rows.filter(c => c.exDate <= session && GONE.includes(c.kind)).map(({ symbol, kind, exDate, factor, to }) => ({ symbol, kind, exDate, factor, ...(to !== undefined && { to }) }));
  const due = historiesDue(symbols, held, [], got.rows.filter(c => c.kind !== 'renamed'), session).filter(s => got.rows.some(c => c.symbol === s));
  const changes = got.rows.filter(c => c.exDate <= session).map(({ symbol, kind, exDate, factor }) => ({ symbol, kind, exDate, factor }));
  return { value: { due, changes, gone }, items: got.rows.length, dropped: got.bad + unclear + events, note: notes(unclear > 0 && `${unclear} splits listed twice with different rates`, events > 0 && `dividends or mergers not clear: ${events}`, due.length > 0 && `history to fetch again: ${few(due)}`, !got.complete && 'the list of changes was not whole') };
}

/**
 * The splits of shares that the evening does not research and that have a price alert all the same, so that a split sets off no false one.
 * Asked for by themselves: a name Alpaca no longer knows must not cost the evening its own list. No price of theirs is fetched.
 */
export async function alertSplits({ db, client, now }: Collect, symbols: readonly string[], market: Market): Promise<Outcome> {
  const session = market.sessions.at(-1)!;
  const got = await new AlpacaPrices(client).changes(symbols, addDays(session, -30), addDays(session, 120), SPLIT_KINDS);
  const { unclear } = await addSplits(db, symbols.filter(s => !got.unknown.includes(s)), got, session, new Date(now()).toISOString());
  return { value: null, items: got.rows.length, dropped: got.bad + unclear, note: notes(!got.complete && `splits not read whole for ${few(symbols)}`, got.complete && got.unknown.length > 0 && `not known at Alpaca: ${few(got.unknown)}`) };
}

/**
 * The whole history of a few names, all or nothing: a cut-off answer would leave a name half old and half new. Gives the
 * names that were left as they are: their split is not in the provider's past prices yet, or a share's price moved too far today.
 */
export async function history({ db, client, now }: Collect, symbols: readonly string[], market: Market, kind: 'shares' | 'coins', changes: readonly PriceChange[] = []): Promise<Outcome<{ left: string[]; moved: Move[] }>> {
  const prices = new AlpacaPrices(client);
  const days = kind === 'shares' ? market.sessions : utcDays(addDays(market.coinSession, 1 - COIN_DAYS), market.coinSession);
  const got = kind === 'shares' ? await prices.shares(symbols, days[0]!, delayed(now()), 'sip') : await prices.coins(symbols, days[0]!, days.at(-1)!);
  if (!got.complete) throw new Error('a history came only in part');
  const early = notAdjusted(got.rows, changes, days.at(-1)!);
  const moved = kind === 'shares' ? bigMoves(got.rows, days.at(-1)!).filter(m => !early.includes(m.symbol)) : [];
  const left = [...early, ...moved.map(m => m.symbol)];
  const { lost } = await addHistory(db, got.rows.filter(b => !left.includes(b.symbol)));
  return { value: { left, moved }, items: symbols.length - got.missing.length - left.length, dropped: got.missing.length + left.length + got.bad + lost, note: notes(moved.length > 0 && `${MOVED}: ${few(moved.map(m => `${m.symbol} (${m.pct}%)`))}`, early.length > 0 && `split not in the past prices yet, so no price tonight: ${few(early)}`, got.missing.length > 0 && `no history: ${few(got.missing)}`, got.bad > 0 && `${got.bad} bad rows`) };
}

/** The fund the weekly report compares with (docs/34 section 2). It is in no universe: nobody researches it or trades it. */
export const COMPARED = 'SPY';
/** Its prices, by the same rules as a share's: its own changes, its new days, and its whole history when that is due. */
export async function comparedPrices(c: Collect, market: Market): Promise<Outcome> {
  const known = await priceChanges(c, [COMPARED], market);
  const today = await sharePrices(c, [COMPARED], market, 'sip', known.value.due);
  const due = known.value.due.length > 0 || today.value.due.length > 0;
  const whole = due ? await history(c, [COMPARED], market, 'shares', known.value.changes) : null;
  const last = whole ?? today;
  return { value: null, items: last.items, dropped: last.dropped, note: last.note };
}

/**
 * Whether each name's own price of the day is stored now, however often it had to be asked for. One stored while its day was still running is
 * none, and one from a single exchange (`one`) is there to work with, and is no whole evening.
 */
export async function pricesThere({ db, now }: Collect, shares: readonly string[], session: string | null, coins: readonly string[], coinSession: string): Promise<Outcome<{ missing: string[]; one: string[] }>> {
  const at = new Date(now()).toISOString(), missing: string[] = [], one: string[] = [];
  for (const [names, day] of [[shares, session], [coins, coinSession]] as const) {
    if (day === null) continue;
    const there = new Map((await barsAsOf(db, names, day, day, at)).filter(b => b.fetchedAt >= finalAt(b)).map(b => [b.symbol, b.source]));
    missing.push(...names.filter(s => !there.has(s)));
    one.push(...names.filter(s => there.get(s) === 'iex'));
  }
  const bad = missing.length + one.length;
  return { value: { missing, one }, items: (session === null ? 0 : shares.length) + coins.length - bad, dropped: bad, note: notes(missing.length > 0 && `${NO_PRICE}: ${few(missing)}`, one.length > 0 && `${ONE_EXCHANGE}: ${few(one)}`) };
}

/** Days missing from what is stored, the middle included. A hole would shift every average that spans it, unseen. */
export async function findGaps({ db, now }: Collect, symbols: readonly string[], days: readonly string[]): Promise<Outcome> {
  const all: string[] = [];
  for (let k = 0; k < symbols.length; k += 20) {
    const group = symbols.slice(k, k + 20);
    const held = await barsAsOf(db, group, days[0]!, days.at(-1)!, new Date(now()).toISOString());
    for (const [symbol, missing] of gaps(group, held, days)) all.push(missing.length === days.length ? `${symbol} has no bars` : `${symbol} ${missing.length} from ${missing[0]!}`);
  }
  return { value: null, items: symbols.length - all.length, dropped: all.length, note: all.length ? `days missing: ${few(all)}` : null };
}

/** The bar of the UTC day still running, for the price a coin is bought at. Last of the collect steps, to be as fresh as it can. */
export async function coinPrices({ db, client, now }: Collect, symbols: readonly string[]): Promise<Outcome> {
  const today = new Date(now()).toISOString().slice(0, 10);
  const got = await new AlpacaPrices(client).coins(symbols, today, today);
  await addBars(db, got.rows);
  return { value: null, items: symbols.length - got.missing.length, dropped: got.missing.length + got.bad, note: notes(got.missing.length > 0 && `no fresh price: ${few(got.missing)}`) };
}

// ---- news ----
const NEWS_DAYS = 3;
/**
 * So many shares without one story between them is a source that has fallen silent, and no quiet day. On the quietest of the days counted, Sunday 27 December
 * 2026, 88 of the 286 shares of the pool were in public headlines (GDELT's files), 362 headlines in all, and the list
 * in force is the busiest of them. How many stories Alpaca has on such a day is not known, so the bound is none at all.
 */
const SILENT_FROM = 50;
/** `left`: the names whose news did not all come. They are not bought this evening, and the next one asks for that time again (ADR-023). */
export interface ReadNews { /** Shares without a story in three days. */ quiet: string[]; left: string[]; refused: string[] }
/** Alpaca first (DAT-020). */
export async function news({ db, client, now }: Collect, asks: readonly { since: string; names: readonly string[] }[], everyone: readonly string[]): Promise<Outcome<ReadNews>> {
  const at = new Date(now()).toISOString(), symbols = asks.flatMap(a => a.names), left = new Set<string>(), refused: string[] = [];
  const told = new Set<string>(); // the shares with a story: one about a coin says nothing of them
  let items = 0, bad = 0, stories = 0;
  for (const { since, names } of asks) {
    const got = await new AlpacaNews(client).since(names, since, at, everyone), { added, lost } = await addNews(db, got.rows);
    items += added; stories += got.rows.length; bad += got.bad + lost; refused.push(...got.unknown);
    for (const s of lost ? names : got.cut) left.add(s);
    for (const s of got.rows.flatMap(r => r.symbols)) if (!s.includes('/') && names.includes(s)) told.add(s);
  }
  const shares = symbols.filter(s => !s.includes('/')).length, silent = told.size === 0 && shares >= SILENT_FROM;
  if (silent) for (const s of symbols) left.add(s);
  const after = new Date(now() + MINUTE).toISOString(); // the rows just stored count too
  const have = new Set((await newsAsOf(db, symbols, new Date(now() - NEWS_DAYS * DAY).toISOString(), after)).filter(n => n.provider !== 'sec').map(n => n.symbol));
  // That no coin at all has a story is no quiet day: either the feed has no coins, or it knows them by another name. The page came, so nothing else tells of it.
  const coins = symbols.filter(s => s.includes('/')), noCoins = !left.size && coins.length > 0 && !coins.some(s => have.has(s));
  return { value: { quiet: symbols.filter(s => !have.has(s) && !s.includes('/')), left: [...left], refused }, items, dropped: bad, note: notes(silent && 'not one story about any share', left.size > 0 && `the news was not whole for ${left.size} of ${symbols.length} names`, noCoins && `NO NEWS OF ANY COIN in ${NEWS_DAYS} days, out of ${coins.length}`, bad > 0 && `${bad} bad items`, `stories: ${stories}, about ${told.size} of ${shares} shares`) };
}

/** What was written about these names before they came to the list, as far back as a grave headline can stop a buy (ADR-023). Gives the names it was read for. After `until` nothing is asked. */
export async function newsBefore({ db, client, now }: Collect, symbols: readonly string[], everyone: readonly string[], until: number): Promise<Outcome<string[]>> {
  if (now() > until) return { value: [], items: 0, dropped: 0, note: 'left for the next evening: the time for older news was used up' };
  const since = new Date(now() - LONGEST_STOP_MS).toISOString();
  const got = await new AlpacaNews(client).since(symbols, since, new Date(now()).toISOString(), everyone), { added, lost } = await addNews(db, got.rows);
  const read = lost ? [] : symbols.filter(s => !got.cut.includes(s) && !got.unknown.includes(s));
  return { value: read, items: added, dropped: got.bad + lost, note: notes(`pages: ${got.asked}`, read.length < symbols.length && `the older news was not whole for ${few(symbols.filter(s => !read.includes(s)))}`, got.bad > 0 && `${got.bad} bad items`) };
}

/** One story about several names comes once for each: put together again when both its link and its headline agree (DAT-021). */
export function mergeStories(items: readonly (NewsItem & Stored)[]): (NewsItem & Stored)[] {
  const stories = new Map<string, NewsItem & Stored>();
  for (const n of items) {
    const key = `${n.url} ${headlineKey(n.headline)}`, first = stories.get(key);
    stories.set(key, first ? { ...first, symbols: [...new Set([...first.symbols, ...n.symbols])].sort() } : n);
  }
  return [...stories.values()];
}

/** Finnhub for the names Alpaca had nothing for. It covers North American companies only: silence about others is a gap. */
export async function backupNews({ db, client, now }: Collect, symbols: readonly string[]): Promise<Outcome> {
  const got = await new FinnhubNews(client).since(symbols, new Date(now() - NEWS_DAYS * DAY).toISOString(), new Date(now()).toISOString());
  const have = new Set(got.rows.flatMap(n => n.symbols));
  const { added, lost } = await addNews(db, mergeStories(got.rows));
  const none = symbols.filter(s => !have.has(s));
  return { value: null, items: added, dropped: got.bad + lost, note: notes(none.length > 0 && `no news anywhere: ${few(none)}`, got.bad > 0 && `${got.bad} bad items`) };
}

// ---- SEC ----
/** The names' company ids: those we know from their filings, and SEC's list when one is new or a month begins (DAT-030). */
export async function secIds({ db, client }: Collect, symbols: readonly string[], londonDate: string): Promise<Outcome<[string, string][]>> {
  const known = await companyIds(db, symbols);
  if (known.size === symbols.length && !londonDate.endsWith('-01')) return { value: [...known], items: known.size, dropped: 0, note: null };
  const fresh = await new SecFacts(client).companies(symbols);
  if (!fresh && !known.size) throw new Error("SEC's list of companies could not be read");
  const all = new Map([...known, ...(fresh ?? [])]);
  const none = symbols.filter(s => !all.has(s));
  return { value: [...all], items: all.size, dropped: none.length, note: notes(none.length > 0 && `not in SEC's list: ${few(none)}`) };
}

/**
 * Keeps what is new in one company's list, and that it was read: after its filings, and as "not known" when an 8-K was lost, for then nobody can
 * say what that told of. An 8-K without its numbers is not stored: a filing goes in once, so it would stay without them when SEC gives them later.
 */
export async function keepFilings(db: D1Database, symbol: string, got: FilingList, oldest: string): Promise<{ rows: FilingList['rows']; added: number }> {
  const rows = got.rows.filter(f => f.filedAt >= oldest), { added } = await addFilings(db, rows.filter(f => !isEvent(f.form) || f.items));
  if (got.read) await addFilingRead(db, symbol, got.eventsLost ? null : got.files, got.read, rows.filter(f => isEvent(f.form) && f.items));
  return { rows, added };
}

/** New filings of a few names, the news they make, and which names have a report whose facts we do not hold (DAT-022, DAT-031). */
export async function filings({ db, client, now }: Collect, ids: readonly (readonly [string, string])[], names: ReadonlyMap<string, string>): Promise<Outcome<{ symbol: string; cik: string; period: string }[]>> {
  const sec = new SecFacts(client);
  const recent = new Date(now() - NEWS_DAYS * DAY).toISOString(), after = new Date(now() + 60 * MINUTE).toISOString();
  const reports: { symbol: string; cik: string; period: string }[] = [];
  let added = 0, dropped = 0;
  for (const [symbol, cik] of ids) {
    const got = await sec.filings(symbol, cik);
    dropped += got.bad;
    if (!got.complete) { dropped++; continue; }
    const oldest = new Date(now() - EVENT_DAYS * DAY).toISOString(), { rows, added: fresh } = await keepFilings(db, symbol, got, oldest);
    added += fresh;
    await addNews(db, rows.filter(f => FORMS.includes(f.form) && f.filedAt >= recent).map(f => filingNews(f, names.get(symbol) ?? symbol)));
    const last = (await filingsAsOf(db, [symbol], oldest, after)).find(f => REPORTS.includes(f.form) && f.period !== null);
    if (last?.period && !(await factsAsOf(db, [symbol], after)).some(f => f.taxonomy !== 'finnhub' && f.periodEnd >= last.period!)) reports.push({ symbol, cik, period: last.period });
  }
  return { value: reports, items: added, dropped, note: notes(dropped > 0 && `${dropped} filings or lists could not be read`) };
}

/**
 * A reading older than this counts for no buy (ADR-024), so it does not count here either. One or two odd names are no news; more
 * than this, in percent, is a fault of ours or of SEC's and no single company's. */
const READ_DAYS = 3, UNKNOWN_FEW = 2, UNKNOWN_MAX_PCT = 10;
/**
 * For how many shares it is known whether they told the SEC of something grave. Without it nobody buys them, and an evening that finds nothing to
 * buy for that reason must not look like a careful one.
 */
export async function eventNumbers({ db, now }: Collect, shares: readonly string[]): Promise<Outcome<boolean>> {
  const at = now(), since = new Date(at - READ_DAYS * DAY).toISOString(), known = await eventFilingsAsOf(db, shares, new Date(at - EVENT_DAYS * DAY).toISOString(), new Date(at).toISOString());
  const none = shares.filter(s => { const k = known.get(s); return !k?.files || k.readAt < since || k.filings.some(f => !f.items); });
  return { value: none.length <= Math.max(UNKNOWN_FEW, (shares.length * UNKNOWN_MAX_PCT) / 100), items: shares.length - none.length, dropped: none.length, note: notes(none.length > 0 && `not known whether they told the SEC of something grave, so not bought: ${few(none)}`) };
}

/** A file that fails in the same way for so many evenings is taken for one that never reads well. */
const EVENINGS_FAILED = 3;
export async function facts({ db, client, now }: Collect, report: { symbol: string; cik: string; period: string }): Promise<Outcome> {
  const got = await new SecFacts(client).facts(report.symbol, report.cik, report.period);
  // All or none: `filings` takes a report with any figure for held, so half of them would stay half until the next report. The next evening asks again.
  // But one file that never reads well must not cost a company all the others for good. A call that was not made at all says nothing about its file.
  const never = await Promise.all(got.failed.map(async ({ params, drop }) => drop.tries > 0 && sameAnswerFor(db, { ...drop, paramsHash: await hashOf(params) }, EVENINGS_FAILED, now())));
  const whole = never.every(Boolean), left = whole ? got.failed.map(f => f.tag) : [];
  const { added, lost } = await addFacts(db, whole ? got.rows : []);
  return { value: null, items: added, dropped: got.bad + lost, note: notes(!whole && `the facts of ${report.symbol} did not all come, so none is kept`, left.length > 0 && `${report.symbol} without ${left.join(', ')}, which failed on ${EVENINGS_FAILED} evenings running`, whole && !got.rows.length && `${report.symbol} has no figure under a tag we know`) };
}

// ---- events ----
/** The market's earnings dates for 30 days, and the coins' figures (DAT-040, DAT-043). Null for what is not asked for. */
export async function events({ db, client }: Collect, shares: readonly string[] | null, coins: readonly string[] | null, londonDate: string): Promise<Outcome> {
  const nothing = { rows: [], bad: 0, complete: true };
  const dates = shares ? await new FinnhubEvents(client).earnings(shares, londonDate, addDays(londonDate, 30)) : nothing;
  const one = await addEarnings(db, dates.rows);
  const figures = coins ? await new ProviderReference(client).coins(coins) : nothing;
  const two = await addCoinFigures(db, figures.rows);
  const none = (coins ?? []).filter(s => !figures.rows.some(f => f.symbol === s));
  return { value: null, items: one.added + two.added, dropped: dates.bad + figures.bad + none.length, note: notes(!dates.complete && 'no earnings dates', none.length > 0 && `no figures: ${few(none)}`) };
}

/** Six days and a bit: an evening that begins a little earlier than last week's still counts as a week later. */
const RELEASES_AFTER = 6.5 * DAY, RELEASES_AHEAD = 120;
/** The days of the economic releases ahead, each once a week (DAT-042). One that brought nothing is asked for again the next evening. */
export async function releases({ db, client, now }: Collect, londonDate: string): Promise<Outcome> {
  const heard = await releasesHeard(db), due = economy.releases.filter(r => !(now() - Date.parse(heard.get(r.key) ?? '') < RELEASES_AFTER)), from = new FredReleases(client);
  let items = 0, dropped = 0;
  const none: string[] = [];
  for (const { key, title, fred_release_id: id, time_new_york: clock } of due) {
    const got = await from.days(id, londonDate, addDays(londonDate, RELEASES_AHEAD));
    const { added, lost } = await addReleases(db, got.rows.map(r => ({ ...r, key, title, timeLondon: ukClock(fromNewYork(r.date, clock)) })));
    items += added; dropped += got.bad + lost;
    if (!got.rows.length) none.push(key);
  }
  return { value: null, items, dropped, note: notes(none.length > 0 && `no day ahead for: ${none.join(', ')}`) };
}

/** Who gets the weekly look today: every name once a week, spread over the days. And whoever's earnings day has just passed. */
export async function sweepToday({ db, now }: Collect, shares: readonly string[], londonDate: string): Promise<string[]> {
  const day = Math.floor(Date.parse(londonDate) / DAY) % 7;
  const reported = new Set((await nextEarningsAsOf(db, shares, addDays(londonDate, -4), new Date(now()).toISOString())).filter(e => e.date <= londonDate).map(e => e.symbol));
  return shares.filter((s, k) => k % 7 === day || reported.has(s));
}
export async function sweep({ db, client }: Collect, symbols: readonly string[]): Promise<Outcome> {
  const from = new FinnhubEvents(client);
  let items = 0, dropped = 0;
  for (const symbol of symbols) {
    const [counts, results] = [await from.recommendations(symbol), await from.surprises(symbol)];
    items += (await addRecommendations(db, counts.rows)).added + (await addFacts(db, surpriseFacts(results.rows))).added;
    dropped += counts.bad + results.bad + (counts.complete ? 0 : 1) + (results.complete ? 0 : 1);
  }
  return { value: null, items, dropped, note: null };
}
