// Screen 35, Research schedule (APP-235): the runs to come, the days New York is closed, the last good run and what was missed. Read only.
import type { Context } from 'hono';
import { demoSchedule } from '@pentad/shared/demo';
import type { Schedule } from '@pentad/shared/schemas';
import market from '../../../../config/market-days.json';
import trading from '../../../../config/trading.json';
import type { Env } from '../env.ts';
import { fromLondon } from '../providers/zones.ts';
import { london } from '../run/schedule.ts';
import { firstUniverseDay } from '../storage/universe.ts';
import { accountOf, nextRunAt } from './rows.ts';

const { RUN_TIME_LONDON } = trading.run;
const DAY = 86_400_000, AHEAD = 7, BACK = 14, CLOSED_SHOWN = 6;
/** So long after its start a run is over or late, as the watchdog has it. */
const LATE_MS = 3_600_000;
const CLOSED: Readonly<Record<string, string>> = market.closed;
const plus = (day: string, n: number): string => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

/** What a run of that day covers. Only what the exchange has published is known: beyond that it is not guessed. */
export function coverOf(day: string): Pick<Schedule['runs'][number], 'covers' | 'closed'> {
  if ([0, 6].includes(new Date(day).getUTCDay())) return { covers: 'coins', closed: 'Weekend' };
  if (day < market.from || day > market.until) return { covers: 'not_known', closed: null };
  const closed = CLOSED[day] ?? null;
  return { covers: closed ? 'coins' : 'all', closed };
}

/** The runs to come: one for each London day, also when the clocks change. */
export function runsAhead(now: number, count = AHEAD): Schedule['runs'] {
  const runs: Schedule['runs'] = [];
  for (let at = nextRunAt(now); runs.length < count; at = nextRunAt(Date.parse(at))) { const day = london(Date.parse(at)).date; runs.push({ day, at, ...coverOf(day) }); }
  return runs;
}

const WHAT: Readonly<Record<string, Schedule['missed'][number]['what'] | undefined>> = { failed: 'failed', degraded: 'not_whole', running: 'not_finished', scheduled: 'not_finished' };

export async function schedule(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, now = Date.now();
  if (DATA_SOURCE === 'demo') return c.json(demoSchedule(mode));
  const account = await accountOf(db), today = london(now).date, prefix = `daily-${account ?? ''}-`;
  // Tonight's run counts once it had its hour.
  const lastDue = now >= Date.parse(fromLondon(today, RUN_TIME_LONDON)) + LATE_MS ? today : plus(today, -1);
  // A day before there was a list of names is not missed.
  const began = account === null ? null : await firstUniverseDay(db);
  const [past, good] = account === null ? [] : await db.batch([
    db.prepare('SELECT run_id AS id, status FROM v_run_status WHERE run_id BETWEEN ?1 || ?2 AND ?1 || ?3').bind(prefix, plus(lastDue, 1 - BACK), lastDue),
    db.prepare("SELECT run_id AS id, since AS at FROM v_run_status WHERE status = 'complete' AND substr(run_id, 1, length(?1)) = ?1 ORDER BY run_id DESC LIMIT 1").bind(prefix),
  ]);
  const status = new Map((past?.results as { id: string; status: string }[] | undefined ?? []).map(r => [r.id, r.status]));
  const missed: Schedule['missed'] = [];
  if (began !== null) for (let day = lastDue; day > plus(lastDue, -BACK) && day >= began; day = plus(day, -1)) {
    const id = `${prefix}${day}`, was = status.get(id), ended = was === undefined ? 'no_run' : WHAT[was];
    // It may still be going until the next evening is due.
    const what = ended === 'not_finished' && now < Date.parse(fromLondon(plus(day, 1), RUN_TIME_LONDON)) ? 'late' : ended;
    if (what) missed.push({ day, what, run_id: was === undefined ? null : id });
  }
  const answer: Schedule = {
    as_of: new Date(now).toISOString(), mode, sample: false, run_time: RUN_TIME_LONDON, runs: runsAhead(now),
    closed_days: Object.entries(CLOSED).filter(([day]) => day >= today).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, CLOSED_SHOWN).map(([day, name]) => ({ day, name })), closed_known_until: market.until,
    last_good: (good?.results[0] as { id: string; at: string } | undefined) ?? null, missed, looked_back_days: BACK, has_list: began !== null,
  };
  return c.json(answer);
}
