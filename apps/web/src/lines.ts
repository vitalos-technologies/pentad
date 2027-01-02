import { useSyncExternalStore } from 'react';
import { newYorkTrades } from '@pentad/shared/new-york';
import type { Bars, Lines } from '@pentad/shared/schemas';
import { join, read } from './api.ts';
import type { Line, Point } from './components/curve.ts';

/** The Worker asks for them every five minutes at most, so the app does not ask more often either. */
const EACH_MS = 270_000;
let lines: Lines | null = null, asked = 0;
const listeners = new Set<() => void>();
/** One question for the whole app. It is never a fault of the timer's when nothing comes: then the last lines stand, or none. */
const ask = async (): Promise<boolean> => {
  if (Date.now() - asked < EACH_MS) return true;
  asked = Date.now();
  const got = await read<Lines>('/api/lines');
  if (got.state === 'ready') lines = got.data;
  if (got.state === 'signed-out') lines = null;
  // No answer of now: the next screen that shows one asks again.
  if (got.state !== 'ready' || got.saved !== null) asked = 0;
  for (const l of listeners) l();
  return true;
};
const seen = (): void => { if (document.visibilityState === 'visible') void ask(); };
let leave = (): void => { /* nobody looks yet */ };
const listen = (l: () => void): (() => void) => {
  if (listeners.size === 0) {
    // The app's own timer reads them again with the coins, every five minutes, by night and at weekends too (APP-018).
    const out = join({ ask, moves: () => ({ shares: false, coins: true, until: null }) });
    document.addEventListener('visibilitychange', seen);
    leave = () => { out(); document.removeEventListener('visibilitychange', seen); };
  }
  listeners.add(l);
  void ask();
  return () => { listeners.delete(l); if (listeners.size === 0) leave(); };
};
/** The lines of the day for every name on the list, or null while there are none (APP-303). */
export const useLines = (): Lines | null => useSyncExternalStore(listen, () => lines);

/** A name's price in an answer, with the time it is of. */
export interface Priced { symbol: string; price: string | null; change_bps: number | null; priced_on?: string | null; priced_at?: string | null }
type Part = Omit<NonNullable<Lines['shares']>, 'names'>;
const DAY = 86_400_000, MINUTE = 60_000, NEAR = 15 * MINUTE;
const isCoin = (symbol: string): boolean => symbol.includes('/');

/**
 * What is drawn for a name: the steps that are over, and after them the newest price. The move beside the line is of the price's own day,
 * so a line of another day is not drawn: when a new day has begun, and none of its steps is there, its price alone is.
 */
export function within({ day, from, to, step }: Part, known: readonly (string | null)[], { price, change_bps: move, priced_on: on, priced_at: at }: Priced): Line | null {
  if (price === null || !on) return null;
  const start = Date.parse(from), when = at ? Date.parse(at) : null, own = day ?? new Date(Date.parse(to) - 1).toISOString().slice(0, 10);
  // A coin has no close: its time goes on to the newest price.
  const long = Math.max(Date.parse(to), day === null ? when ?? 0 : 0) - start, last = Number(price), before = move === null ? null : last / (1 + move / 10_000);
  if (on < own || (on > own && when === null)) return null;
  if (day !== null && on > day) { const gone = (when! - start) % DAY / long; return { points: [], before, now: [gone > 2 ? 0 : Math.min(1, gone), last] }; }
  const points = known.flatMap((p, k): Point[] => (p === null ? [] : [[Math.min(1, (k * step * MINUTE) / long), Number(p)]])), end = points.at(-1)?.[0] ?? -1;
  const x = when === null ? 1 : Math.min(1, Math.max(0, (when - start) / long));
  // At the close both are of the same moment, and the price that is written beside the line is the one it ends at.
  return x > end ? { points, before, now: [x, last] } : { points: x === 1 ? [...points.slice(0, -1), [1, last]] : points, before, now: null };
}
const partOf = (all: Lines | null, symbol: string): NonNullable<Lines['shares']> | null => [all?.coins, all?.shares].find(p => p?.names[symbol]) ?? null;
/** Null: there is no line for this price. */
export const lineOf = (all: Lines | null, of: Priced): Line | null => { const part = partOf(all, of.symbol); return part && within(part, part.names[of.symbol]!, of); };

/** Whether a price is of now and its market open. Only then does the dot at the end of a line move: a still market has a still line. */
export const isLive = ({ symbol, priced_at: at }: Priced, now = Date.now()): boolean => Boolean(at) && Math.abs(now - Date.parse(at!)) < NEAR && (isCoin(symbol) || newYorkTrades(now));

/** Up to when a line goes, where the price beside it is later than that. The full feed comes a quarter of an hour late. */
export const endsAt = ({ from, to, step }: Part, steps: number, { priced_at: at }: Priced): string | null => {
  const end = Date.parse(from) + steps * step * MINUTE;
  return end < (at ? Date.parse(at) : Date.parse(to)) ? new Date(end).toISOString() : null;
};
/** The same for a list: the earliest of its lines, and whether only those of its coins end early. */
export function endOf(all: Lines | null, rows: readonly Priced[]): { at: string; coins: boolean } | null {
  const ends = rows.flatMap(r => { const part = partOf(all, r.symbol), line = part && lineOf(all, r), at = line?.points.length ? endsAt(part!, part!.names[r.symbol]!.length - 1, r) : null; return at === null ? [] : [{ at, coin: isCoin(r.symbol) }]; });
  return ends.length ? { at: ends.map(e => e.at).sort()[0]!, coins: ends.every(e => e.coin) && !rows.every(r => isCoin(r.symbol)) } : null;
}

/** A name's chart in finer bars (DAT-061) up to its newest price: one day with its whole time, a week with a place for each bar. */
export function innerLine(of: Bars): Line {
  const { bars, session, step: each, price } = of, step = each!, prices = [bars[0]!.open, ...bars.map(b => b.close)];
  if (session) {
    const from = Date.parse(session.from), part: Part = { ...session, step, day: isCoin(of.symbol) ? null : session.from.slice(0, 10) }, known = Array.from({ length: (Date.parse(session.to) - from) / (step * MINUTE) + 1 }, (): string | null => null);
    known[0] = bars[0]!.open;
    for (const b of bars) known[(Date.parse(b.at) - from) / (step * MINUTE) + 1] = b.close;
    while (known.at(-1) === null) known.pop();
    const line = within(part, known, of);
    // Before the first bar of a new day the session before it stands, as it ended.
    return line?.points.length ? line : { points: known.flatMap((p, k): Point[] => (p === null ? [] : [[(k * step * MINUTE) / (Date.parse(session.to) - from), Number(p)]])) };
  }
  const late = isLater(of), places = prices.length - (late ? 0 : 1);
  return { points: prices.map((p, k) => [k / places, Number(p)]), now: late ? [1, Number(price)] : null };
}
const lastEnd = ({ bars, step }: Pick<Bars, 'bars' | 'step'>): number => Date.parse(bars.at(-1)!.at) + step! * MINUTE;
/** Whether the price over a chart is later than its last bar. A close has no time of its own: it is later when it is of that day or after it, and another price. */
const isLater = (of: Bars): boolean => (of.priced_at ? Date.parse(of.priced_at) > lastEnd(of) : of.session ? Date.parse(of.session.to) > lastEnd(of) : (of.priced_on ?? '') >= of.bars.at(-1)!.at.slice(0, 10) && Number(of.price) !== Number(of.bars.at(-1)!.close));
/** Up to when such a chart goes, where the price over it is later: said wherever the fainter piece leads on to that price. */
export const innerEnd = (of: Bars): string | null => (isLater(of) ? new Date(lastEnd(of)).toISOString() : null);

/** Several shares as one line, each weighing the same and counted from its close before, which is 1. */
export function together(all: Lines | null, rows: readonly Priced[]): Line | null {
  const own = rows.flatMap(r => { const l = lineOf(all, r); return l?.before ? [{ ...l, before: l.before }] : []; }), late = own.flatMap(l => (l.now ? [l.now[0]] : []));
  if (own.length === 0) return null;
  const mean = (price: (l: (typeof own)[number]) => number | undefined): number => own.reduce((sum, l) => sum + (price(l) ?? l.before) / l.before, 0) / own.length;
  return {
    // Where one was not traded in a step, its price before that still stands.
    points: [...new Set(own.flatMap(l => l.points.map(([x]) => x)))].sort((a, b) => a - b).map(x => [x, mean(l => l.points.filter(p => p[0] <= x).at(-1)?.[1])]),
    before: 1, now: late.length ? [Math.max(...late), mean(l => (l.now ?? l.points.at(-1))?.[1])] : null,
  };
}
