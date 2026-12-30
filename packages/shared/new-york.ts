// When New York trades, for the app's timer and for what it may make the Worker ask (APP-018).
const CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' });

/** By the clock alone, 09:30 to 16:00 on a weekday. A holiday and a short day count as open: then the last price is asked for once too often, and nothing is missed. */
export function newYorkTrades(ms: number): boolean {
  const p = Object.fromEntries(CLOCK.formatToParts(ms).map(({ type, value }) => [type, value])), minute = Number(p.hour) * 60 + Number(p.minute);
  return p.weekday !== 'Sat' && p.weekday !== 'Sun' && minute >= 9 * 60 + 30 && minute < 16 * 60;
}
