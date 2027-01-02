// Prices while somebody looks (DAT-064, ADR-046). An open page says which stocks and coins it shows; one connection to Alpaca for shares and
// one for coins gives their trades, and what is new goes to the page once a second. Nothing is stored, and nothing else reads it: no agent,
// no run, no check, no alert, no stop and no order. The prices of the minute (routes/quotes.ts) go on beside it and stand in for it.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { logFault } from '../log.ts';
import { isObject, orNull, decimal, time } from '../providers/check.ts';

/** Alpaca's free plan gives 30 shares at a time, from one exchange. As many coins are more than the list has. */
export const MOST = 30;
/** The page says every 20 seconds that it is there. */
export const SILENT_MS = 50_000;
/** Then the page opens a new one, and its sign-in is checked anew. */
export const LONGEST_MS = 15 * 60_000;
const MINUTE = 60_000, EACH_MS = 1000, MESSAGES_A_MINUTE = 40, LONGEST_MESSAGE = 2000, NAMES = 100;
/** A clock that is a little behind Alpaca's. Further ahead, a time is no time. */
const AHEAD_MS = 5000;

/** Why a connection ended, for the page: it may open a new one at once, never, in a minute, after the evening's analysis, or much later, because there were enough today. */
export const ENDS = { again: 4000, never: 4001, busy: 4002, evening: 4003, enough: 4004 } as const;
export type Market = 'shares' | 'coins';
/** A connection to Alpaca that is open and not yet accepted, or why there is none. */
export type Dial = (market: Market) => Promise<WebSocket | Exclude<keyof typeof ENDS, 'never'>>;
/** In decimal text, and when that trade was made. */
export interface LivePrice { price: string; at: string }
/** What goes to the page: new prices, null for one that was taken back, or the names that come by themselves from now on. */
export interface ToPage { prices?: Record<string, LivePrice | null>; live?: string[] }

export interface Settings {
  page: WebSocket;
  dial: Dial;
  keys: { key: string; secret: string };
  /** Of the names a page asked for, those on Pentad's list. Nothing else a page says goes any further. */
  covered: (symbols: readonly string[]) => Promise<ReadonlySet<string>>;
  /** The evening's analysis has Alpaca to itself. */
  mustWait: () => Promise<boolean>;
  /** When the sign-in ends, in ms. */
  signedInUntil: number;
  now?: () => number;
}

const SYMBOL = /^[A-Z0-9][A-Z0-9./]{0,14}$/;
const marketOf = (symbol: string): Market => (symbol.includes('/') ? 'coins' : 'shares');
/** What a page asks for. Null: this is no question of ours. */
export function askedFor(data: unknown): string[] | null {
  if (typeof data !== 'string' || data.length > LONGEST_MESSAGE) return null;
  let said: unknown;
  try { said = JSON.parse(data); } catch { return null; }
  const names = isObject(said) ? said.symbols : null;
  return Array.isArray(names) && names.length <= NAMES && names.every((n): n is string => typeof n === 'string' && SYMBOL.test(n)) ? [...new Set(names)] : null;
}

/**
 * Trades that are made at no price of the moment, by the signs the exchanges give them: an average (W, and B outside Nasdaq), told late or out of order (Z, U), agreed earlier or on other terms (P, C, N, R, H, V, 4, 7),
 * and the official opening and closing price sent once more (Q, M, 9). One such sign is enough. Less than a hundred shares (I) is a trade like any other.
 */
const OF_ANOTHER_KIND = new Set(['W', 'Z', 'U', 'P', 'C', 'N', 'R', 'H', 'V', '4', '7', 'Q', 'M', '9']);
const counts = (signs: unknown, tape: unknown): boolean => !Array.isArray(signs) || !signs.some(s => OF_ANOTHER_KIND.has(s as string) || (s === 'B' && tape !== 'C'));
/** Each coin has a bar every minute, so a line for coins that says nothing for so long is dead. Shares may be silent. */
const DEAD_MS = 3 * 60_000, SIGNS_IN_MS = 10_000;

/** The last trade of a share, as Alpaca numbers it: it may be taken back or put right. */
interface Last extends LivePrice { trade: string | null }
interface Line { socket: WebSocket; since: number; heard: number; ready: boolean; /** What Alpaca was asked for. */ on: Set<string>; /** What it says that it sends. */ sends: string[] }

/** Ties a page to Alpaca until one of them ends it. */
export function relay({ page, dial, keys, covered, mustWait, signedInUntil, now = () => Date.now() }: Settings): void {
  const lines = new Map<Market, Line>(), opening = new Set<Market>(), last = new Map<string, Last>(), fresh = new Map<string, LivePrice | null>();
  let wanted: Record<Market, Set<string>> = { shares: new Set(), coins: new Set() }, asked = '', question = 0, over = false;
  let heard = now(), looked = now(), messages: number[] = [];
  const until = Math.min(now() + LONGEST_MS, signedInUntil);

  const end = (code: number): void => {
    if (over) return;
    over = true;
    clearInterval(timer);
    for (const { socket } of lines.values()) close(socket);
    lines.clear();
    close(page, code);
  };
  const say = (what: ToPage): void => { if (!over) try { page.send(JSON.stringify(what)); } catch { end(ENDS.again); } };
  const sayWhich = (): void => say({ live: [...lines.values()].flatMap(l => l.sends) });

  /** Has Alpaca send what is wanted, and no longer what isn't. */
  const settle = (market: Market): void => {
    const line = lines.get(market), want = wanted[market];
    if (!line) { if (want.size) void open(market); return; }
    if (!want.size) { lines.delete(market); close(line.socket); sayWhich(); return; }
    if (!line.ready) return;
    const gone = [...line.on].filter(s => !want.has(s)), came = [...want].filter(s => !line.on.has(s));
    for (const [action, names] of [['unsubscribe', gone], ['subscribe', came]] as const) if (names.length) line.socket.send(JSON.stringify({ action, trades: names, ...(market === 'coins' && { bars: names }) }));
    line.on = new Set(want);
  };
  const open = async (market: Market): Promise<void> => {
    if (opening.has(market)) return;
    opening.add(market);
    const socket = await dial(market).catch(() => 'again' as const);
    opening.delete(market);
    if (typeof socket === 'string') {
      if (socket === 'again') logFault('live', 'no connection');
      else if (socket === 'enough') logFault('live', 'no more connections today');
      else if (socket === 'busy') logFault('live', 'no room in this minute');
      end(ENDS[socket]);
      return;
    }
    const line: Line = { socket, since: now(), heard: now(), ready: false, on: new Set(), sends: [] };
    socket.addEventListener('message', e => { if (lines.get(market) === line) take(market, line, e.data); });
    // Ended by Alpaca, and not by us: the page asks for a new one.
    for (const event of ['close', 'error'] as const) socket.addEventListener(event, () => { if (lines.get(market) === line) end(ENDS.again); });
    socket.accept();
    if (over) { close(socket); return; }
    lines.set(market, line);
    if (!wanted[market].size) { settle(market); return; }
    socket.send(JSON.stringify({ action: 'auth', ...keys }));
  };
  const take = (market: Market, line: Line, data: unknown): void => {
    let all: unknown;
    try { all = typeof data === 'string' ? JSON.parse(data) : null; } catch { all = null; }
    line.heard = now();
    for (const m of Array.isArray(all) ? all : []) {
      if (!isObject(m)) continue;
      if (m.T === 'b') price(market, m, m.c, null);
      else if (m.T === 't') { if (market === 'coins' || counts(m.c, m.z)) price(market, m, m.p, tradeOf(m.x, m.i)); }
      else if (m.T === 'x') putRight(m, tradeOf(m.x, m.i), null);
      else if (m.T === 'c') putRight(m, tradeOf(m.x, m.oi), counts(m.cc, m.z) ? m : null);
      else if (m.T === 'success' && m.msg === 'authenticated') { line.ready = true; settle(market); }
      else if (m.T === 'subscription') { line.sends = Array.isArray(m.trades) ? m.trades.filter((s): s is string => typeof s === 'string' && wanted[market].has(s)) : []; sayWhich(); }
      else if (m.T === 'error') {
        const code = typeof m.code === 'number' ? m.code : 0;
        if (code === 405) { logFault('live', 'too many names'); continue; } // those it has go on
        if (code === 406) { logFault('live', 'another page has the one connection there is'); end(ENDS.busy); return; }
        // Our keys or our plan: trying again helps nobody. 404 is only that the sign-in came too late.
        if ([401, 402, 403, 409].includes(code)) { logFault('live', 'the keys or the plan were refused'); end(ENDS.never); return; }
        logFault('live', 'refused');
        end(ENDS.again);
        return;
      }
    }
  };
  const price = (market: Market, { S: symbol, t }: Record<string, unknown>, of: unknown, trade: string | null): void => {
    if (typeof symbol !== 'string' || !wanted[market].has(symbol)) return;
    const read = orNull(() => ({ price: formatDecimal(parseDecimal(decimal(of, 'above zero'))), at: time(t) })), before = last.get(symbol);
    // A coin's bar carries the time its minute began, so it only speaks where there was no trade since.
    if (!read || Date.parse(read.at) > now() + AHEAD_MS || (before && before.at > read.at)) return;
    last.set(symbol, { ...read, trade });
    if (before?.price !== read.price || Date.parse(read.at) - Date.parse(before.at) >= MINUTE) fresh.set(symbol, read);
  };
  /** The last trade was taken back (`by` null) or put right. What a page has of an older one is gone anyway. */
  const putRight = ({ S: symbol }: Record<string, unknown>, trade: string | null, by: Record<string, unknown> | null): void => {
    const was = typeof symbol === 'string' ? last.get(symbol) : undefined;
    if (typeof symbol !== 'string' || !was || trade === null || was.trade !== trade) return;
    const right = by && orNull(() => formatDecimal(parseDecimal(decimal(by.cp, 'above zero'))));
    if (right) { last.set(symbol, { price: right, at: was.at, trade: tradeOf(by.x, by.ci) }); fresh.set(symbol, { price: right, at: was.at }); }
    else { last.delete(symbol); fresh.set(symbol, null); }
  };

  const ask = async (names: readonly string[]): Promise<void> => {
    const mine = ++question, list = await covered(names), own = names.filter(s => list.has(s)), of = (m: Market): Set<string> => new Set(own.filter(s => marketOf(s) === m).slice(0, MOST));
    if (over || mine !== question) return; // the page shows something else by now
    wanted = { shares: of('shares'), coins: of('coins') };
    settle('shares');
    settle('coins');
  };
  page.addEventListener('message', e => {
    heard = now();
    messages = [...messages.filter(at => at > heard - MINUTE), heard];
    const names = askedFor(e.data);
    if (names === null || messages.length > MESSAGES_A_MINUTE) { end(ENDS.never); return; }
    const key = names.join();
    if (key === asked) return; // it only says that it is there
    asked = key;
    ask(names).catch(() => { logFault('live', 'the list could not be read'); end(ENDS.again); });
  });
  for (const event of ['close', 'error'] as const) page.addEventListener(event, () => end(ENDS.again));

  const look = async (): Promise<void> => { if (await mustWait()) end(ENDS.evening); };
  const timer = setInterval(() => {
    const at = now();
    const dead = [...lines].some(([market, l]) => (l.ready ? market === 'coins' && at - l.heard >= DEAD_MS : at - l.since >= SIGNS_IN_MS));
    if (at >= until || at - heard >= SILENT_MS || dead) { end(ENDS.again); return; }
    if (fresh.size) { say({ prices: Object.fromEntries(fresh) }); fresh.clear(); }
    if (at - looked >= MINUTE) { looked = at; look().catch(() => end(ENDS.again)); }
  }, EACH_MS);
}

/** A trade's number is one exchange's own. */
const tradeOf = (exchange: unknown, id: unknown): string | null => (typeof exchange === 'string' && (typeof id === 'number' || typeof id === 'string') ? `${exchange} ${id}` : null);
/** The other side may have gone already. */
function close(socket: WebSocket, code?: number): void { try { socket.close(code ?? 1000); } catch { /* it is closed */ } }
