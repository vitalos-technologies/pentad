// When each source is read (INT-001). A slot is one time a source has something to give; its id is made of nothing but that time, so the same slot is never two.
import { quiet } from '../../../../config/intelligence.json';
import { stampOf } from '../providers/gdelt.ts';
import { fromLondon, fromNewYork, newYorkClock } from '../providers/zones.ts';
import { london } from '../run/schedule.ts';

/** `due`: from then on it can be read. `until`: after that there is nothing left to make up for. */
export interface Slot { id: string; due: number; until: number }

const MINUTE = 60_000, QUARTER = 15 * MINUTE, HOUR = 3_600_000, DAY = 86_400_000;
const dayBefore = (day: string, n: number): string => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);
const at = (day: string, clock: string): number => Date.parse(fromLondon(day, clock));
const isWeekday = (day: string): boolean => new Date(day).getUTCDay() % 6 !== 0;

/** The evening run has this time to itself. */
export const isQuiet = (now: number): boolean => { const { time } = london(now); return time >= quiet.from && time < quiet.to; };
export const quietEnds = (now: number): number => at(london(now).date, quiet.to);

/** GDELT's files, one each quarter of an hour, oldest first, up to 24 hours back. A file is there a few minutes before the time it is named after. */
export const quarters = (now: number, hours = 24): Slot[] => {
  const last = Math.floor(now / QUARTER) * QUARTER;
  return Array.from({ length: hours * 4 }, (_, k) => last - (hours * 4 - 1 - k) * QUARTER).map(due => ({ id: stampOf(due), due, until: due + 24 * HOUR }));
};

/** Three times a day, after the hours at which the offices publish. Each answer holds the ones before it, so only the newest is of use. */
const CLOCKS = ['07:10', '15:10', '19:30'];
export function threeADay(now: number): Slot[] {
  const today = london(now).date, all = [dayBefore(today, 1), today].flatMap(day => CLOCKS.map(clock => ({ id: `${day}T${clock}`, due: at(day, clock) })));
  const last = all.filter(s => s.due <= now).at(-1)!, next = all.find(s => s.due > now)?.due ?? at(dayBefore(today, -1), CLOCKS[0]!);
  return [{ ...last, until: next }];
}

/** Once a day, just after midnight in New York, so that the turn at 00:07 there is the first to ask. */
export function newYorksNight(now: number): Slot[] {
  const day = newYorkClock(now - 5 * MINUTE).slice(0, 10), due = (d: string): number => Date.parse(fromNewYork(d, '00:05'));
  return [{ id: `${day}T00:05 New York`, due: due(day), until: due(dayBefore(day, -1)) }];
}

/** The companies' own lists by day: each quarter of an hour from six in New York, when SEC opens, and each half hour once the market is open, until the evening run's time. A look that was missed is not made up for. */
function newestSlots(now: number): Slot[] {
  const day = newYorkClock(now).slice(0, 10), open = openAt(now), end = at(day, quiet.from), every = now < open ? QUARTER : 2 * QUARTER, due = Math.floor(now / every) * every;
  return isWeekday(day) && due >= open - EARLY * QUARTER && due < end ? [{ id: `newest:${new Date(due).toISOString().slice(0, 16)}`, due, until: Math.min(due + every, end) }] : [];
}
/** Looks before New York opens, and the most that a day can have. */
const EARLY = 14, LOOKS = 40, openAt = (now: number): number => Date.parse(fromNewYork(newYorkClock(now).slice(0, 10), '09:30'));
/** The number of a look, one after the other within a day. */
export function lookNumber(due: number): number {
  const since = (due - openAt(due)) / QUARTER;
  return Math.floor(due / DAY) * LOOKS + EARLY + (since < 0 ? since : since / 2);
}

/**
 * SEC, in five ways. `lists`: the companies' own lists in the afternoon, for what was filed before New York opened. `joined`: the earlier filings of
 * names that came to the list later. `evening`: what the evening run has just stored. `index`: SEC's list of a whole day, which it finishes in the night after; nothing is missed there, and it is also how the days before the
 * engine began are read, `back` of them. The newest come first. `newest`: some companies' own lists at a time all through the day, after everything else, as the others miss nothing without it.
 */
export function secSlots(now: number, back: number): Slot[] {
  const today = london(now).date, days = Array.from({ length: back + 1 }, (_, k) => dayBefore(today, k));
  return [
    ...days.slice(0, 1).filter(isWeekday).map(day => ({ id: `lists:${day}`, due: at(day, '15:45'), until: at(day, quiet.from) })),
    ...days.slice(0, 1).filter(isWeekday).map(day => ({ id: `joined:${day}`, due: at(day, '12:00'), until: at(day, quiet.from) })),
    ...days.slice(0, 2).map(day => ({ id: `evening:${day}`, due: at(day, quiet.to), until: at(dayBefore(day, -1), '09:00') })),
    ...days.slice(1).filter(isWeekday).map(day => ({ id: `index:${day}`, due: at(dayBefore(day, -1), '09:00'), until: Infinity })),
    ...newestSlots(now),
  ].filter(s => s.due <= now && now < s.until);
}

/** How long a slot that failed is left alone: a quarter of an hour, then twice as long each time, up to six hours. */
export const gapAfter = (tries: number): number => Math.min(QUARTER * 2 ** (tries - 1), 6 * HOUR);
