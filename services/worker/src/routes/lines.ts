// Prices within the day for the screens (DAT-061): the small line of every name on the list (APP-303), and a name's chart of a day or a week.
// They are drawn and nothing else: no rule, no agent and no order reads them.
import type { Context } from 'hono';
import { demoLines } from '@pentad/shared/demo';
import { newYorkEnds } from '@pentad/shared/new-york';
import type { Bars, Lines } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import { ProviderClient } from '../providers/client.ts';
import { innerBars, type InnerBar } from '../providers/within-day.ts';
import { fromNewYork, newYorkClock } from '../providers/zones.ts';
import { noDataYet } from '../respond.ts';
import { openMembers } from '../storage/universe.ts';
import { room } from './quotes.ts';

type C = Context<{ Bindings: Env }>;
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** The full feed may be asked for what is older than 15 minutes. A coin's bar needs a moment until it is there. */
const SHARES_BEHIND = 16 * MINUTE, COINS_BEHIND = MINUTE;
/** One answer is for everybody who asks within this time, and a call that failed is not made again before it. */
const KEEP_MS = 5 * MINUTE;
/** The screen waits for nothing longer than this: then it shows what was known before. */
const PATIENCE_MS = 5000;
const iso = (ms: number): string => new Date(ms).toISOString();

/** The evening run has Alpaca to itself, and beside everybody else a screen asks only while there is room (docs/60). */
const mayAsk = async (env: Env, now: number): Promise<boolean> => env.DATA_SOURCE === 'live' && !await mustWait(env.DB, now) && (await room(env)).now;

/** What is drawn, and the end of its last step. */
interface Known { from: number; until: number }
/**
 * The last answer, from Cloudflare's cache of this data centre, which all copies of the Worker there share. It is asked for again after five
 * minutes, and only when another step is over by then. When it may not be, or nothing comes, the last one stays: it says itself up to when it goes.
 */
async function shared<T extends Known>(c: C, name: string, want: Known, ask: () => Promise<T | null>): Promise<T | null> {
  const now = Date.now(), cache = await caches.open('within-day-1').catch(() => null), key = new URL(`/cache/${name}`, c.req.url).href;
  const kept = await cache?.match(key).then(r => r?.json<{ asked: number; value: T | null }>()).catch(() => undefined), last = kept?.value ?? null;
  if (kept && (now - kept.asked < KEEP_MS || (last?.from === want.from && last.until === want.until))) return last;
  if (!await mayAsk(c.env, now)) return last;
  const value = await ask() ?? last;
  await cache?.put(key, Response.json({ asked: now, value }, { headers: { 'cache-control': `max-age=${DAY / 1000}` } })).catch(() => undefined);
  return value;
}

interface Session { day: string; from: number; to: number }
/** New York's newest sessions that had begun by then, oldest first. */
function sessions(at: number, count: number): Session[] {
  const found: Session[] = [];
  for (let ms = Date.parse(newYorkClock(at).slice(0, 10)); found.length < count; ms -= DAY) {
    const day = iso(ms).slice(0, 10), from = Date.parse(fromNewYork(day, '09:30')), ends = newYorkEnds(day);
    if (from <= at && ends !== null) found.unshift({ day, from, to: Date.parse(fromNewYork(day, ends)) });
  }
  return found;
}
/** The end of the last whole step at a moment. */
const lastStep = (from: number, step: number, at: number): number => from + Math.floor((at - from) / (step * MINUTE)) * step * MINUTE;
/** The newest session of which at least one step can be had. Until then the one before it stands, whole. */
function shareDay(step: number, now: number): Session & { until: number } {
  const at = now - SHARES_BEHIND, last = sessions(at - step * MINUTE, 1)[0]!;
  return { ...last, until: Math.min(last.to, lastStep(last.from, step, at)) };
}
/** A coin is traded all the time: up to the last step that is over. */
function coinTime(step: number, now: number, long: number): { day: null; from: number; to: number; until: number } {
  const until = lastStep(0, step, now - COINS_BEHIND);
  return { day: null, from: until - long, to: until, until };
}

const clientOf = (env: Env): ProviderClient => new ProviderClient(env, { patienceMs: PATIENCE_MS });

type Part = NonNullable<Lines['shares']>;
/** The first price and then the end of every step: null where nothing was traded. */
function pointsOf(bars: readonly InnerBar[], { from, until }: Known, step: number): (string | null)[] {
  const points = Array.from({ length: (until - from) / (step * MINUTE) + 1 }, (): string | null => null);
  for (const b of bars) {
    const k = (b.at - from) / (step * MINUTE);
    if (!Number.isInteger(k)) continue;
    if (k === 0) points[0] = b.open;
    points[k + 1] = b.close;
  }
  return points;
}

/** The list's shares or coins, one question for all of them. Bars of ten minutes for shares and of half an hour for coins: then 130 and 20 names fit on one page of an answer each. */
async function linesOf(c: C, all: readonly string[], version: string, coins: boolean): Promise<Part | null> {
  const now = Date.now(), symbols = all.filter(s => s.includes('/') === coins), step = coins ? 30 : 10, when = coins ? coinTime(step, now, DAY) : shareDay(step, now), { from, until } = when;
  if (!symbols.length) return null;
  const got = await shared(c, `${coins ? 'coins' : 'shares'}/${encodeURIComponent(version)}`, when, async () => {
    const bars = await innerBars(clientOf(c.env), { symbols, coins, step, from, to: until });
    const names = Object.fromEntries([...bars ?? []].map(([s, own]) => [s, pointsOf(own, when, step)] as const).filter(([, points]) => points.some(p => p !== null)));
    // A day on which nobody traded at all is one that the list of closed days does not know: the day before stands.
    return Object.keys(names).length ? { from, until, line: { day: when.day, from: iso(from), to: iso(when.to), step, names } satisfies Part } : null;
  });
  return got?.line ?? null;
}

/** `GET /api/lines`. */
export async function lines(c: C): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoLines(mode));
  const members = await openMembers(db);
  if (!members.length) return noDataYet(c);
  const [shares, coins] = await Promise.all([false, true].map(kind => linesOf(c, members.map(m => m.symbol), members[0]!.version, kind))) as [Part | null, Part | null];
  return c.json({ as_of: new Date().toISOString(), mode, sample: false, shares, coins } satisfies Lines);
}

/** The close of every coin's last whole day, which ends at midnight UTC. The evening stores it, and until then it stands in the coins' lines. */
export async function coinCloses(c: C, symbols: readonly string[], version: string): Promise<Map<string, { day: string; close: string }>> {
  const line = await linesOf(c, symbols, version, true);
  if (!line) return new Map();
  const midnight = Math.floor(Date.parse(line.from) / DAY) * DAY + DAY, k = (midnight - Date.parse(line.from)) / (line.step * MINUTE), day = iso(midnight - DAY).slice(0, 10);
  return new Map(Object.entries(line.names).flatMap(([s, points]) => (points[k] ? [[s, { day, close: points[k] }] as const] : [])));
}

/** A name's own chart (screens 09 and 10): a day in bars of 5 minutes, or 15 for a coin, and a week in bars of 30 minutes, or two hours. Null: the daily closes stand in. */
export async function innerChart(c: C, symbol: string, range: '1D' | '1W'): Promise<Pick<Bars, 'step' | 'session' | 'bars'> | null> {
  const now = Date.now(), coins = symbol.includes('/'), day = range === '1D', step = day ? (coins ? 15 : 5) : coins ? 120 : 30;
  const last = shareDay(step, now), week = coins || day ? [last] : sessions(last.from, 5), when = coins ? coinTime(step, now, day ? DAY : 7 * DAY) : { from: week[0]!.from, until: last.until };
  const got = await shared(c, `${range}/${encodeURIComponent(symbol)}`, when, async () => {
    const all = (await innerBars(clientOf(c.env), { symbols: [symbol], coins, step, from: when.from, to: when.until }))?.get(symbol) ?? [];
    // Shares are traded a little before and after hours too: that is not in a session's line.
    const bars = coins ? all : all.filter(b => week.some(s => b.at >= s.from && b.at + step * MINUTE <= s.to));
    return bars.length ? { ...when, step, session: day ? { from: iso(when.from), to: iso(coins ? when.until : last.to) } : null, bars } : null;
  });
  return got && { step: got.step, session: got.session, bars: got.bars.map(({ at, ...b }) => ({ at: iso(at), ...b })) };
}
