import { useSyncExternalStore } from 'react';
import { newYorkDay, newYorkTrades } from '@pentad/shared/new-york';

/**
 * Prices that come by themselves while a screen is open (APP-311, ADR-046). The app says which stocks and coins are on the screen, and the Worker
 * sends their trades once a second. It stands over what the screen read, and where it stops, the minute's prices go on (now.ts).
 */
const PATH = '/api/live', MOST = 30, SECOND = 1000, SAYS = 20 * SECOND, SETTLES = 250;
/** How long until the next try, by why it ended (the Worker's ENDS): never, after the evening, and when there were enough for today. */
const WAITS: Record<number, number | null> = { 4001: null, 4003: 300 * SECOND, 4004: 1800 * SECOND };
/**
 * For every other end: a second after one that lasted this long. Otherwise two seconds, or 70 where another page has the connection (4002), and twice as
 * long each time, up to a quarter of an hour: each try is one of the day's openings, so a second page left open must not use them up. Not 60: with 1, 2, 4
 * and 8 minutes it would try just when the other page's line is opened anew (LONGEST_MS in the Worker's relay), and the two would take it from each other.
 */
const LASTS = 60 * SECOND, LONGEST = 900 * SECOND, FIRST: Record<number, number> = { 4002: 70 * SECOND };

interface Latest { price: string; at: string }
/** `rose`: against the one before it, null for the first since this stock or coin comes by itself. `changes`: how often it was another price. */
export interface Live extends Latest { rose: boolean | null; changes: number }
const prices = new Map<string, Live>(), wants = new Map<object, readonly string[]>(), listeners = new Set<() => void>();
let version = 0, coming: ReadonlySet<string> = new Set();
const tell = (): void => { version++; for (const l of listeners) l(); };
const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => listeners.delete(l); };
const nobody = (): (() => void) => () => undefined;

const isCoin = (symbol: string): boolean => symbol.includes('/');
const dayOf = (symbol: string, at: string): string => (isCoin(symbol) ? at.slice(0, 10) : newYorkDay(Date.parse(at)));
interface Row { symbol: string; price: string; change_bps: number | null; priced_on: string; priced_at: string }
const isRow = (o: Partial<Row>): o is Row => typeof o.symbol === 'string' && typeof o.price === 'string' && typeof o.priced_at === 'string' && typeof o.priced_on === 'string';
/**
 * The newer price in place of the one that was read, with the move since the same close. Only where both are of one day: a new day, a split or a
 * day's close is the Worker's to say, and it does so within the minute.
 */
function over(row: Row): Row {
  const now = prices.get(row.symbol);
  if (!now || now.at <= row.priced_at || dayOf(row.symbol, now.at) !== row.priced_on) return row;
  const move = row.change_bps, before = move === null ? 0 : Number(row.price) / (1 + move / 10_000);
  return { ...row, price: now.price, priced_at: now.at, change_bps: move === null ? null : Math.round((Number(now.price) / before - 1) * 10_000) };
}
/** Every row with a price in an answer, at any depth. What has not changed stays the same object. */
export function newest<T>(data: T): T {
  if (Array.isArray(data)) {
    if (typeof data[0] !== 'object') return data;
    const all = data.map(newest);
    return (all.some((v, k) => v !== data[k]) ? all : data) as T;
  }
  if (typeof data !== 'object' || data === null) return data;
  let own: object = data;
  for (const [key, v] of Object.entries(data as Record<string, unknown>)) { const n = typeof v === 'object' ? newest(v) : v; if (n !== v) own = { ...own, [key]: n }; }
  return (isRow(own) ? over(own) : own) as T;
}

let socket: WebSocket | null = null, since = 0, said = '', next: ReturnType<typeof setTimeout> | undefined, beat: ReturnType<typeof setInterval> | undefined, tries = 0, rests = false;
/** Shares while New York trades, and coins at any time, in the order in which the screen has them. A list that was opened on a screen comes before the screen's own. */
const shown = (): string[] => {
  const all = [...new Set([...wants.values()].reverse().flat())], trades = newYorkTrades(Date.now());
  return [...(trades ? all.filter(s => !isCoin(s)).slice(0, MOST) : []), ...all.filter(isCoin).slice(0, MOST)];
};
const leave = (): void => { const s = socket; if (s && Date.now() - since >= LASTS) tries = 0; socket = null; said = ''; clearInterval(beat); s?.close(); if (coming.size) { coming = new Set(); tell(); } };
const seen = (): boolean => document.visibilityState === 'visible' && navigator.onLine;
/** `again`: says the same again, so that the Worker knows that somebody is there. */
function settle(again = true): void {
  const names = seen() ? shown() : [];
  if (!names.length) { leave(); return; }
  if (socket) { if (again || names.join() !== said) say(names); return; }
  if (!rests) open();
}
const say = (names: string[]): void => { if (socket?.readyState === 1) { said = names.join(); socket.send(JSON.stringify({ symbols: names })); } };
/** What the screen shows changed: a moment later, so that a walk through the app asks once. */
const soon = (): void => { clearTimeout(change); change = setTimeout(() => { settle(false); }, SETTLES); };
let change: ReturnType<typeof setTimeout> | undefined;
/** A phone may hold a page still as soon as nobody sees it, so the line ends at once then. */
const turned = (): void => { if (seen()) soon(); else { clearTimeout(change); leave(); } };
function open(): void {
  const mine = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${PATH}`);
  socket = mine;
  since = Date.now();
  mine.onopen = () => { if (socket !== mine) return; settle(); beat = setInterval(settle, SAYS); };
  mine.onmessage = e => {
    if (socket !== mine) return;
    const got = JSON.parse(e.data as string) as { prices?: Record<string, Latest | null>; live?: string[] };
    for (const [symbol, price] of Object.entries(got.prices ?? {})) {
      if (!price) { prices.delete(symbol); continue; } // that trade was taken back: what the screen read stands again
      const was = prices.get(symbol);
      prices.set(symbol, { ...price, ...(!was ? { rose: null, changes: 0 } : was.price === price.price ? { rose: was.rose, changes: was.changes } : { rose: Number(price.price) > Number(was.price), changes: was.changes + 1 }) });
    }
    if (got.live) {
      // What changed before it came by itself is no news.
      for (const s of got.live) { const was = prices.get(s); if (was && !coming.has(s)) prices.set(s, { ...was, rose: null }); }
      coming = new Set(got.live);
    }
    tell();
  };
  mine.onclose = e => {
    if (socket !== mine) return;
    leave();
    const own = WAITS[e.code], lasted = Date.now() - since >= LASTS;
    const wait = own !== undefined ? own : lasted && e.code !== 4002 ? SECOND : Math.min((FIRST[e.code] ?? 2 * SECOND) * 2 ** tries++, LONGEST);
    rests = true;
    if (wait !== null) next = setTimeout(() => { rests = false; settle(); }, wait);
  };
}
/** What a screen shows, or null when it has gone. Nobody else opens the connection. */
export function want(who: object, names: readonly string[] | null): void {
  if (wants.size === 0 && names) for (const e of ['visibilitychange', 'online', 'offline']) (e === 'visibilitychange' ? document : window).addEventListener(e, turned);
  if (names) wants.set(who, names); else wants.delete(who);
  if (wants.size === 0) for (const e of ['visibilitychange', 'online', 'offline']) (e === 'visibilitychange' ? document : window).removeEventListener(e, turned);
  soon();
}
/** For a screen with prices: a number that changes with each newer one. */
export const useNewer = (on: boolean): number => useSyncExternalStore(on ? subscribe : nobody, () => (on ? version : 0));
/** The price that comes by itself now: null before the first, and undefined when it doesn't come. */
export const useLive = (symbol: string): Live | null | undefined => useSyncExternalStore(subscribe, () => (coming.has(symbol) ? prices.get(symbol) ?? null : undefined));
/** For tests: as after the app was opened. */
export const forgetLive = (): void => { leave(); clearTimeout(next); clearTimeout(change); wants.clear(); prices.clear(); tries = 0; rests = false; };
