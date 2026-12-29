// The product's day is London's (CLAUDE.md section 5). Pure: the time is passed in, and the machine's zone is never used.
import { utcMillis } from './indicators.ts';

const LONDON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The London date of a UTC time, as YYYY-MM-DD. */
export function londonDate(utc: string): string {
  const parts = LONDON.formatToParts(utcMillis(utc));
  const get = (type: string): string => parts.find(p => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export interface CloseValue { /** When the US session closed, UTC. */ closedAt: string; valueCents: bigint }

/**
 * The value the daily loss is measured from: the last US close before the current London day began. So the evening run
 * compares the day just ended with the close before it, not with the close 15 minutes earlier. Null when there is none.
 */
export function previousCloseValue(closes: readonly CloseValue[], now: string): bigint | null {
  const today = londonDate(now);
  let last: CloseValue | null = null;
  for (const c of closes) {
    if (londonDate(c.closedAt) < today && (!last || utcMillis(c.closedAt) > utcMillis(last.closedAt))) last = c;
  }
  return last?.valueCents ?? null;
}
