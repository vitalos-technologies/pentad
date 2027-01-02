// When New York trades, for the app's timer and for what it may make the Worker ask (APP-018).
import { closed, early } from '../../config/market-days.json';
const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

/** When that day's trading ends in New York, as a clock there says it: 16:00, or 13:00 on a short day. Null on a weekend and on a holiday. */
export const newYorkEnds = (day: string): string | null => (new Date(day).getUTCDay() % 6 === 0 || Object.hasOwn(closed, day) ? null : (early as Record<string, string>)[day] ?? '16:00');

const clockOf = (ms: number): Record<string, string> => Object.fromEntries(CLOCK.formatToParts(ms).map(({ type, value }) => [type, value]));
/** The day it is in New York. */
export const newYorkDay = (ms: number): string => { const p = clockOf(ms); return `${p.year}-${p.month}-${p.day}`; };

/** From the opening at 09:30 to the close, by New York's own clock. A closing that nobody knew of beforehand counts as open: then the last price is asked for too often, and nothing is missed. */
export function newYorkTrades(ms: number): boolean {
  const p = clockOf(ms), time = `${p.hour}:${p.minute}`, ends = newYorkEnds(`${p.year}-${p.month}-${p.day}`);
  return ends !== null && time >= '09:30' && time < ends;
}
