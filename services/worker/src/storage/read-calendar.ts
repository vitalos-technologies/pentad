// Screen 08 (APP-109): earnings dates and economic releases of one week, and the reminders on them (ALR-007).
import type { Calendar, CalendarEvent } from '@pentad/shared/schemas';
import config from '../../../../config/economic-events.json';
import { FRED } from '@pentad/shared/credits';
import { ukClock } from '@pentad/core/format';
import { fromLondon, fromNewYork } from '../providers/zones.ts';
import { notice } from './notify.ts';
import { heldNames, named, shownNames, type ShownName } from './names.ts';
import { ownerDidIfChanged } from './owner.ts';

const DAY = 86_400_000;
const plus = (day: string, n: number): string => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const mondayOf = (day: string): string => plus(day, -((new Date(day).getUTCDay() + 6) % 7));
/** An answer older than this is not believed any more, as for the fact sheets (company.ts). */
const KEEP_DAYS = 9;
const WHEN: Record<string, string> = { bmo: 'Earnings, before the US market opens', amc: 'Earnings, after the US market closes', dmh: 'Earnings, during US market hours' };

interface Found { id: string; kind: 'earnings' | 'economy'; date: string; at: string | null; title: string; note: string; symbol: string | null; /** FRED gave its day. */ fred?: true }

const heard = (table: string, key: string): string => `t.fetched_at = (SELECT MAX(v.fetched_at) FROM ${table} v WHERE v.${key} = t.${key} AND v.fetched_at <= MIN(?3, date(t.event_date, '+1 day')))`;

/** The economic days alone, by the same rule. */
export async function economyOf(db: D1Database, from: string, to: string, now: string): Promise<Found[]> {
  const releases = (await db.prepare(`SELECT DISTINCT t.event_key AS key, t.title, t.event_date AS date, t.time_london AS clock FROM economic_events t WHERE t.event_date BETWEEN ?1 AND ?2 AND ${heard('economic_events', 'event_key')}`)
    .bind(from, to, now).all<{ key: string; title: string; date: string; clock: string | null }>()).results;
  // By New York's clock: for some weeks in March and in autumn the UK is an hour nearer to it.
  const fixed = config.fixed.flatMap(f => f.dates.filter(d => d >= from && d <= to).map((date): Found => ({ id: `economy:${f.key}:${date}`, kind: 'economy', date, at: fromNewYork(date, f.time_new_york), title: f.title, note: `${f.note}${f.tentative ? ', date not confirmed' : ''}`, symbol: null })));
  const noteOf = new Map(config.releases.map(r => [r.key, r.note]));
  return [
    ...fixed,
    ...releases.map(r => ({ ...r, note: noteOf.get(r.key) ?? 'Economic release' })).map((r): Found => ({ id: `economy:${r.key}:${r.date}`, kind: 'economy', date: r.date, at: r.clock ? fromLondon(r.date, r.clock) : null, title: r.title, note: r.note, symbol: null, fred: true })),
  ];
}

/**
 * What was, or is, planned for these days. Each day is told as it was last heard by the end of that day: a date that has moved is
 * gone from the days ahead, and a week that is over still shows what came.
 */
async function eventsOf(db: D1Database, from: string, to: string, now: string, names: ReadonlyMap<string, ShownName>): Promise<Found[]> {
  const earnings = (await db.prepare(`SELECT DISTINCT t.symbol, t.event_date AS date, t.hour FROM earnings_events t WHERE t.event_date BETWEEN ?1 AND ?2 AND ${heard('earnings_events', 'symbol')} AND julianday(MIN(?3, date(t.event_date, '+1 day'))) - julianday(t.fetched_at) <= ${KEEP_DAYS}`)
    .bind(from, to, now).all<{ symbol: string; date: string; hour: string | null }>()).results;
  return [
    ...earnings.map((e): Found => ({ id: `earnings:${e.symbol}:${e.date}`, kind: 'earnings', date: e.date, at: null, title: names.get(e.symbol)?.name ?? e.symbol, note: WHEN[e.hour ?? ''] ?? 'Earnings', symbol: e.symbol })),
    ...await economyOf(db, from, to, now),
  ];
}

/** `watched`: the whole watchlist, handed in: the evening's notices come from this file too, and its code stays apart from that list (ENG-010). */
export async function readCalendar(db: D1Database, accountId: string, watched: readonly string[], week: string | undefined, today: string, now: string): Promise<Pick<Calendar, 'selected' | 'days' | 'reminders_set' | 'credit'>> {
  const monday = mondayOf(week ?? today), names = await shownNames(db), held = await heldNames(db, accountId), own = [...new Set([...watched, ...held])];
  const set = new Set((await db.prepare("SELECT event_id AS id FROM reminders WHERE account_id = ? AND status = 'set'").bind(accountId).all<{ id: string }>()).results.map(r => r.id));
  const all = await eventsOf(db, monday, plus(monday, 6), now, names);
  // By the clock; then what has only a day, his own names first, then by name.
  const rank = (e: Found): number => { const k = e.symbol === null ? -1 : own.indexOf(e.symbol); return k === -1 && e.symbol !== null ? own.length : k; };
  all.sort((a, b) => (a.at === b.at ? 0 : (a.at ?? '~') < (b.at ?? '~') ? -1 : 1) || rank(a) - rank(b) || a.title.localeCompare(b.title));
  const days = Array.from({ length: 7 }, (_, k) => plus(monday, k)).map(date => ({
    date, events: all.filter(e => e.date === date).map((e): CalendarEvent => ({ id: e.id, kind: e.kind, at: e.at, title: e.title, note: e.note, name: e.symbol === null ? null : { ...named(names, e.symbol), held: held.has(e.symbol) }, reminder: set.has(e.id) })),
  }));
  return { selected: days.some(d => d.date === today) ? today : days.find(d => d.events.length)?.date ?? monday, days, reminders_set: set.size, credit: all.some(e => e.fred) ? FRED : null };
}

/** 'unknown' when there is no such event, 'late' when its reminder would lie in the past. */
export async function setReminder(db: D1Database, accountId: string, id: string, on: boolean, now: string, newId: string): Promise<'done' | 'unknown' | 'late'> {
  if (!on) { await db.batch([db.prepare("DELETE FROM reminders WHERE account_id = ? AND event_id = ? AND status = 'set'").bind(accountId, id), ownerDidIfChanged(db, accountId, 'reminder_removed', { kind: 'event', id }, {}, now)]); return 'done'; }
  const date = /:(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
  if (!date || Number.isNaN(Date.parse(date))) return 'unknown';
  const event = (await eventsOf(db, date, date, now, new Map())).find(e => e.id === id);
  if (!event) return 'unknown';
  // Half an hour before, or at eight in the morning when only the day is known.
  const fireAt = event.at ? new Date(Date.parse(event.at) - 30 * 60_000).toISOString() : fromLondon(date, '08:00');
  if (fireAt <= now) return 'late';
  await db.batch([db.prepare("INSERT INTO reminders (id, account_id, event_kind, event_id, fire_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (account_id, event_kind, event_id) DO UPDATE SET status = 'set', fire_at = ?5").bind(newId, accountId, event.kind, id, fireAt, now), ownerDidIfChanged(db, accountId, 'reminder_set', { kind: 'event', id }, { title: event.title, fire_at: fireAt }, now)]);
  return 'done';
}

/**
 * Whether a newer answer names another day for this event, and not this one. A provider that has been silent since says nothing of a
 * move, and an event from the config that is not in it any more was taken out by us.
 */
async function hasMoved(db: D1Database, id: string, date: string, now: string): Promise<boolean> {
  const [kind, key] = id.split(':') as [string, string], [table, column] = kind === 'earnings' ? ['earnings_events', 'symbol'] : ['economic_events', 'event_key'];
  if (config.fixed.some(f => f.key === key)) return true;
  const { results } = await db.prepare(`SELECT event_date AS date FROM ${table} WHERE ${column} = ?1 AND fetched_at = (SELECT MAX(fetched_at) FROM ${table} WHERE ${column} = ?1 AND fetched_at <= ?2)`).bind(key, now).all<{ date: string }>();
  return results.length > 0 && !results.some(r => r.date === date);
}

/** Tells of what is due. A reminder more than half a day late says nothing any more. Gives how many were told. */
export async function tellReminders(db: D1Database, today: string, now: string): Promise<number> {
  const { results } = await db.prepare("SELECT id, account_id AS accountId, event_id AS eventId, fire_at AS fireAt FROM reminders WHERE status = 'set' AND fire_at <= ? ORDER BY fire_at, id LIMIT 50").bind(now).all<{ id: string; accountId: string; eventId: string; fireAt: string }>();
  if (!results.length) return 0;
  const names = await shownNames(db);
  let told = 0;
  for (const r of results) {
    const date = r.eventId.slice(-10), late = Date.parse(now) - Date.parse(r.fireAt) > DAY / 2;
    const event = late ? undefined : (await eventsOf(db, date, date, now, names)).find(e => e.id === r.eventId);
    const subject = event?.title ?? names.get(r.eventId.split(':')[1] ?? '')?.name ?? 'An event';
    const dayAndMonth = `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]!}`, day = date === today ? 'Today' : dayAndMonth;
    const word = event ? { title: event.kind === 'earnings' ? `${subject}: earnings` : subject, body: event.at ? `${day}, ${ukClock(event.at)} UK` : `${day}. ${event.note}` }
      : !late && await hasMoved(db, r.eventId, date, now) ? { title: `${subject}: the date has moved`, body: `The calendar no longer shows it on ${dayAndMonth}.` }
        : { title: `${subject}: the date could not be confirmed`, body: `It was planned for ${dayAndMonth}. Nothing newer has been heard.` };
    // The change first: one that was cleared or set anew meanwhile is not told.
    const [done] = await db.batch([
      db.prepare("UPDATE reminders SET status = ?2 WHERE id = ?1 AND status = 'set' AND fire_at = ?3").bind(r.id, late ? 'missed' : 'told', r.fireAt),
      ...(late ? [] : [notice(db, { accountId: r.accountId, kind: 'reminder', category: 'alerts', ...word, link: '/calendar', dedupeKey: `reminder:${r.id}:${r.fireAt}`, ...(event?.symbol && { symbol: event.symbol }) }, now, 'changes() > 0')]),
    ]);
    if (!late) told += done!.meta.changes;
  }
  return told;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
