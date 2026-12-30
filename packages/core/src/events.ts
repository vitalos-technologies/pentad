// No new buy of a share for some days after its company has told the SEC of something grave (ADR-024): the item numbers of a Form 8-K.
// Pure. It can only keep a buy from being made; nothing here sells. A company that files other forms (6-K) gives no such numbers.
import { londonDate } from './days.ts';
import { ukDay } from './format.ts';
import { utcMillis } from './indicators.ts';

const DAY_MS = 86_400_000;

/** One Form 8-K: when the SEC took it, and its item numbers as "4.02". Null when it came without them: every 8-K has at least one. */
export interface EventFiling { filedAt: string; items: readonly string[] | null }
export interface EventStopRules {
  /** Calendar days without a new buy, by item number. The day of the filing is the first. */ days: Readonly<Record<string, number>>;
  /** How old the last successful reading of a company's filings may be. */ readWithinDays: number;
}
/** What is known of one share's filings. Anything that could not be found out is null, never a guess. */
export interface EventsKnown {
  /** Whether the company files Form 8-K at all. */ filesThem: boolean | null;
  /** When its list was last read, also when nothing new was in it. */ readAt: string | null;
  filings: readonly EventFiling[] | null;
}

const SAID: Readonly<Record<string, string>> = {
  '1.03': 'of its bankruptcy', '3.01': 'of a possible delisting or a move to another exchange', '4.02': "that earlier accounts can't be relied on",
};
export const EVENTS_NOT_READ = "Whether the company told the SEC of something grave isn't known, so buying waits.";

/** Why this share may not be bought now, or null. What is not known, not valid or read too long ago blocks. */
export function eventStop(known: EventsKnown, rules: EventStopRules, now: string): string | null {
  if (known.filesThem === false) return null;
  const numbers = Object.entries(rules.days);
  if (known.filesThem !== true || known.readAt === null || known.filings === null || ![rules.readWithinDays, ...numbers.map(([, n]) => n)].every(n => Number.isSafeInteger(n) && n > 0)) return EVENTS_NOT_READ;
  let last: { until: number; filedAt: string; item: string } | null = null;
  try {
    const at = utcMillis(now), age = at - utcMillis(known.readAt);
    if (age < 0 || age > rules.readWithinDays * DAY_MS) return EVENTS_NOT_READ;
    const today = Date.parse(londonDate(now));
    for (const { filedAt, items } of known.filings) {
      if (utcMillis(filedAt) > at) continue; // not known yet at this time
      if (!items?.length) return EVENTS_NOT_READ;
      for (const [item, days] of numbers) {
        if (!items.includes(item)) continue;
        const until = Date.parse(londonDate(filedAt)) + days * DAY_MS;
        if (until > today && (last === null || until > last.until)) last = { until, filedAt, item };
      }
    }
  } catch { return EVENTS_NOT_READ; }
  if (last === null) return null;
  return `No buy before ${ukDay(new Date(last.until).toISOString(), now)}: on ${ukDay(last.filedAt, now)} the company told the SEC ${SAID[last.item] ?? `of an event under item ${last.item}`}.`;
}
