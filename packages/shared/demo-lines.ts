// The sample's prices within the day (APP-303, DAT-061): invented, the same each time, with the shape of a real session, and ending at the
// sample's own price and move.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Bar, Lines } from './schemas/index.ts';
import { assetOf, envelope, type Mode } from './demo-common.ts';

const MINUTE = 60_000, DAY = 86_400_000;
const isCoin = (symbol: string): boolean => assetOf(symbol).class === 'crypto';
const iso = (ms: number): string => new Date(ms).toISOString();

/** Numbers between 0 and 1 that only look like chance: one name gives the same ones each time. */
function dice(name: string): () => number {
  let a = 0x9e3779b9;
  for (const c of name) a = Math.imul(a ^ c.charCodeAt(0), 0x85ebca6b) ^ (a >>> 13);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A session is busy at its open and again at its close. */
const busy = (part: number): number => 0.6 + 1.2 * (1 - part) ** 5 + 0.6 * part ** 8;

/** `steps` bars from one price to another. `wild`: how far a whole stretch wanders, as a part of the price. */
function walk(name: string, { steps, from, to, wild, begins, every, volume }: { steps: number; from: number; to: number; wild: number; begins: (k: number) => number; /** Steps of one session. */ every: number; volume: number }): Bar[] {
  const roll = dice(name), bell = (): number => (roll() + roll() + roll() - 1.5) * 2, way = [0];
  let push = 0;
  for (let k = 0; k < steps; k++) { push = 0.7 * push + 0.45 * bell(); way.push(way[k]! + (push + 0.6 * bell()) * busy((k % every) / every)); }
  const size = wild / Math.sqrt(steps), price = (k: number): number => from + ((to - from) * k) / steps + from * size * (way[k]! - (way[steps]! * k) / steps);
  return Array.from({ length: steps }, (_, k) => {
    const open = price(k), close = price(k + 1), reach = (): number => 1 + size * roll() * 0.9;
    return { at: iso(begins(k)), open: open.toFixed(2), high: (Math.max(open, close) * reach()).toFixed(2), low: (Math.min(open, close) / reach()).toFixed(2), close: close.toFixed(2), volume: Math.round((volume / steps) * busy((k % every) / every) * (0.7 + 0.9 * roll())) };
  });
}

/** New York's session of the sample's day, and the newest quarter of an hour that was over for a coin. */
const OPEN = Date.parse('2026-12-28T14:30:00Z'), CLOSE = Date.parse('2026-12-28T21:00:00Z'), QUARTER = 15 * MINUTE, LAST = Math.floor(Date.parse(demo.meta.as_of) / QUARTER) * QUARTER;
/** The sessions of its week. On Christmas Eve New York closes at 13:00. */
const WEEK = [['2026-12-21', 13], ['2026-12-22', 13], ['2026-12-23', 13], ['2026-12-24', 7], ['2026-12-28', 13]] as const;

export interface Inner { step: number; session: { from: string; to: string } | null; bars: Bar[] }
/** One day, or about a week, in finer bars. */
export function demoInner(symbol: string, range: '1D' | '1W'): Inner {
  const { price, change_pct: pct } = assetOf(symbol), coin = isCoin(symbol), move = pct / 100, before = price / (1 + move), gap = move * 0.25, wild = Math.max(coin ? 0.016 : 0.011, Math.abs(move) * 0.5);
  if (range === '1D') {
    const from = coin ? LAST - DAY : OPEN, to = coin ? LAST : CLOSE, step = coin ? 15 : 5, steps = (to - from) / (step * MINUTE);
    return { step, session: { from: iso(from), to: iso(to) }, bars: walk(symbol, { steps, from: coin ? before * 0.994 : before * (1 + gap), to: price, wild, begins: k => from + k * step * MINUTE, every: steps, volume: 5e6 }) };
  }
  const halves = WEEK.flatMap(([day, n]) => Array.from({ length: n }, (_, k) => Date.parse(`${day}T14:30:00Z`) + k * 30 * MINUTE)), twoHours = 120 * MINUTE, last = Math.floor(LAST / twoHours) * twoHours;
  const at = coin ? Array.from({ length: 84 }, (_, k) => last - (84 - k) * twoHours) : halves;
  return { step: coin ? 120 : 30, session: null, bars: walk(`${symbol} week`, { steps: at.length, from: price / (1 + move * 1.6), to: price, wild: wild * 2, begins: k => at[k]!, every: coin ? 84 : 13, volume: 25e6 }) };
}

/** The small lines: every second step of the same day. */
export function demoLines(mode: Mode): Lines {
  const all = Object.keys(demo.assets), part = (coins: boolean): Lines['shares'] => {
    const of = all.filter(s => isCoin(s) === coins).map(s => [s, demoInner(s, '1D')] as const), { step, session } = of[0]![1];
    return { day: coins ? null : session!.from.slice(0, 10), ...session!, step: step * 2, names: Object.fromEntries(of.map(([s, { bars }]) => [s, [bars[0]!.open, ...bars.filter((_, k) => k % 2 === 1).map(b => b.close)]])) };
  };
  return { ...envelope(mode), shares: part(false), coins: part(true) };
}
