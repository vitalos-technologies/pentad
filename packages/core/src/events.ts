// What a company has told the SEC of something grave, by the item numbers of its Form 8-K, for as long as it stands; and no new buy of its
// share for just as long (ADR-024). Pure. It can only keep a buy from being made; nothing here sells. A company that files Form 6-K alone
// gives no such numbers, so nothing is known of it and nothing is stopped.
import { londonDate } from './days.ts';
import { ukDay } from './format.ts';
import { utcMillis } from './indicators.ts';

const DAY_MS = 86_400_000;
/** An item number as it has to stand here. Anything else, two numbers in one text too, was not read. */
const ITEM = /^\d\.\d\d$/;

/** One Form 8-K: when the SEC took it, and its item numbers as "4.02". Null when it came without them: every 8-K has at least one. */
export interface EventFiling { filedAt: string; items: readonly string[] | null }
export interface EventRules {
  /** Calendar days for which an event stands, by item number. The day of the filing is the first. */ days: Readonly<Record<string, number>>;
  /** How old the last whole reading of a company's filings may be. */ readWithinDays: number;
}
/** What is stored of one share's filings. */
export interface EventsKnown { /** Which form the company files; null when it can't be told. */ files: '8-K' | '6-K' | null; /** When its list was last read whole, also when nothing new was in it. */ readAt: string | null; filings: readonly EventFiling[] }
export interface StandingEvent { item: string; filedAt: string; /** The first London day on which it stands no more. */ until: string }
export type Standing = { state: 'read'; /** The one that stands longest first. */ events: StandingEvent[] } | { state: 'not known' } | { state: 'files other forms' };

/** What a company told the SEC under a number, after "told the SEC". */
export const EVENT_WORDS: Readonly<Record<string, string>> = {
  '1.03': 'of its bankruptcy or receivership', '3.01': 'of a possible delisting or a move to another exchange', '4.02': "that earlier accounts can't be relied on",
};
export const EVENTS_NOT_READ = "Whether the company told the SEC of something grave isn't known, so buying waits.";
/** The evening's own reading of the news ended early or didn't come: a silent source must not look like a quiet day (ADR-023). */
export const NEWS_NOT_READ = "Tonight's news could not be read, so buying waits.";
/** The same for one name that is new on the list: its headlines from before it came. */
export const OLDER_NEWS_NOT_READ = 'Its older news could not be read, so buying waits.';

const NO_BUY = 'No buy before ';
/** Whether a reason not to buy comes from here: it names what the company told, which is for the Owner and not for a model (ADR-024). */
export const isEventReason = (reason: string): boolean => [EVENTS_NOT_READ, NEWS_NOT_READ, OLDER_NEWS_NOT_READ].includes(reason) || reason.startsWith(NO_BUY);

/** The events that stand now. What is missing, not valid or read too long ago is "not known", never "nothing". */
export function eventsStanding(known: EventsKnown | null, rules: EventRules, now: string): Standing {
  const numbers = Object.entries(rules.days), events: StandingEvent[] = [];
  if (!known?.files || !numbers.length || ![rules.readWithinDays, ...numbers.map(([, n]) => n)].every(n => Number.isSafeInteger(n) && n > 0)) return { state: 'not known' };
  try {
    const at = utcMillis(now), today = londonDate(now), until = (filedAt: string, days: number): string => new Date(Date.parse(londonDate(filedAt)) + days * DAY_MS).toISOString().slice(0, 10);
    // Known at this time, and young enough for the longest of the rules: what an older one said stands no more, whatever it was.
    const longest = Math.max(...numbers.map(([, days]) => days)), young = known.filings.filter(f => utcMillis(f.filedAt) <= at && until(f.filedAt, longest) > today);
    // A company that files Form 6-K and has told something on an 8-K all the same is held to it like any other.
    if (known.files === '6-K' && !young.length) return { state: 'files other forms' };
    const age = known.readAt === null ? NaN : at - utcMillis(known.readAt);
    if (!(age >= 0 && age <= rules.readWithinDays * DAY_MS) || young.some(f => !f.items?.length || !f.items.every(i => ITEM.test(i)))) return { state: 'not known' };
    for (const { filedAt, items } of young) {
      for (const [item, days] of numbers) if (items!.includes(item) && until(filedAt, days) > today) events.push({ item, filedAt, until: until(filedAt, days) });
    }
  } catch { return { state: 'not known' }; }
  return { state: 'read', events: events.sort((a, b) => (a.until > b.until ? -1 : a.until < b.until ? 1 : 0)) };
}

/** Why this share may not be bought now, or null. What is not known blocks. */
export function eventStop(known: EventsKnown | null, rules: EventRules, now: string): string | null {
  const s = eventsStanding(known, rules, now);
  if (s.state === 'not known') return EVENTS_NOT_READ;
  const last = s.state === 'read' ? s.events[0] : undefined;
  return last ? `${NO_BUY}${ukDay(`${last.until}T12:00:00Z`, now)}: on ${ukDay(last.filedAt, now)} the company told the SEC ${EVENT_WORDS[last.item] ?? `of an event under item ${last.item}`}.` : null;
}
