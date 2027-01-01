// Every hour: all readings of all names, sectors and markets, kept where they say something new, and the risks and opportunities that open,
// change or end (INT-030, INT-033). It speaks of now: an hour that was missed is not made up, the next one says how things stand.
import config from '../../../../config/intelligence.json' with { type: 'json' };
import sectors from '../../../../config/intel-sectors.json' with { type: 'json' };
import { londonDate } from '@pentad/core/days';
import { assess } from '@pentad/core/intel/assess';
import { follow, type Step } from '@pentad/core/intel/findings';
import { asRead, enoughRead } from '@pentad/core/intel/readings';
import type { Reading } from '@pentad/core/intel/rows';
import type { Env } from '../env.ts';
import type { StepResult } from '../pipeline/run.ts';
import { instant } from '../storage/asof.ts';
import { addReadings, openFindings, pastReadings, readWorld, saysMore, writeFindings } from './store-readings.ts';
import { namesOn } from '../storage/universe.ts';
import { newsFiles } from './store-stories.ts';

const READINGS = ['news', 'momentum', 'insiders', 'events', 'reaction', 'sector', 'macro', 'risk', 'opportunity', 'overall', 'confidence'];

export interface ReadingsDone extends StepResult { changed: { opened: number; changed: number; closed: number } }
export async function readingsJob(env: Pick<Env, 'DB'>, slot: string): Promise<ReadingsDone> {
  const db = env.DB, asOf = instant(slot), changed = { opened: 0, changed: 0, closed: 0 };
  const done = (items: number, note: string): ReadingsDone => ({ items, dropped: 0, costMicroUsd: 0, note, changed });
  const covered = await namesOn(db, londonDate(asOf));
  if (!covered.length) return done(0, 'there is no list of names yet');
  // A slot that comes late must not write over what a later one found.
  if (await db.prepare("SELECT 1 FROM intel_readings WHERE subject IN ('market', 'crypto') AND reading = 'overall' AND as_of > ? LIMIT 1").bind(asOf).first()) return done(0, 'a later hour has been worked out');

  const subjects = [...covered.map(c => c.symbol), ...new Set(covered.filter(c => c.assetClass === 'us_equity').map(c => `sector:${c.sector}`)), 'market', 'crypto'];
  const world = await readWorld(db, covered, asOf), past = await pastReadings(db, subjects, READINGS, asOf, config.direction.days), open = await openFindings(db);
  const files = await newsFiles(db, asOf), newsRead = enoughRead(files, config), all = assess(world, sectors, asOf, config, past.earlier).map(a => ({ ...a, readings: a.readings.map(x => (x.reading === 'news' ? asRead(x, files, config) : x)) })), fresh: { subject: string; reading: Reading }[] = [], steps: Step[] = [];
  for (const { subject, readings, risk, opportunity } of all) {
    const daily = readings.some(r => r.reading === 'overall') ? 'overall' : 'sector';
    for (const reading of readings) if (saysMore(reading, past.last(subject, reading.reading), asOf, reading.reading === daily)) fresh.push({ subject, reading });
    for (const [kind, found] of [['risk', risk], ['opportunity', opportunity]] as const) {
      const step = found && follow(kind, subject, open.get(`${kind} ${subject}`) ?? null, found, past.earlier(subject, kind).day1, asOf);
      // While the news isn't read, that nothing speaks for a finding any more isn't known.
      if (step && (step.do !== 'close' || newsRead)) steps.push(step);
    }
  }
  // A name that left the list is looked at no more, and what was open about it must not stay so.
  const known = new Set(all.map(a => a.subject));
  for (const f of open.values()) if (!known.has(f.subject)) steps.push({ do: 'close', id: f.id, why: 'It has left the list of names.' });
  await writeFindings(db, steps, asOf);
  const added = await addReadings(db, fresh, config.version, asOf);
  for (const s of steps) if (s.do === 'open') changed.opened++; else if (s.do === 'close') changed.closed++; else if (s.row.changedAt === asOf) changed.changed++;
  const spoken = all.filter(a => a.readings.some(r => r.reading === 'overall' && r.value !== null)).length;
  return done(added, `${added} readings changed; ${spoken} of ${covered.length} names with an overall reading; ${changed.opened} findings opened, ${changed.changed} changed, ${changed.closed} closed`);
}
