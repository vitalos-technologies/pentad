// Reads what the official bodies publish (INT-071): each of them at its own hour, and each page as often as it changed. No model sees a word of it.
import type { Endpoint } from '../../providers/endpoints.ts';
import { readNotices } from '../../providers/notices.ts';
import { Later, answered, type Job } from '../job.ts';
import { roomAt } from '../sec.ts';
import type { Slot } from '../slots.ts';
import { BODIES, keyOf, type Body } from './notices.ts';
import { addNotices } from './store.ts';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** Twenty past: after the engine's other offices. */
const every = (hours: number) => (now: number): Slot[] => { const long = hours * HOUR, due = Math.floor((now - 20 * MINUTE) / long) * long + 20 * MINUTE; return [{ id: new Date(due).toISOString().slice(0, 16), due, until: due + long }]; };
/** Each body is a job of its own, so that one that fails stops no other. The SEC's day is shared with the evening run, which comes first. */
export const noticeJobs = (bodies: readonly Body[] = BODIES.filter(b => b.on)): Job[] => bodies.map(b => ({
  source: `notices:${b.id}`, slots: every(b.every_hours), most: 1, work: (w, slot) => w.step(slot, async () => {
    if (b.endpoint.startsWith('sec.') && await roomAt(w.env.DB, w.now()) < 1) throw new Later();
    const { value, fetchedAt } = answered(await readNotices(w.client(), b.endpoint as Endpoint, b.hosts, w.now()));
    return { items: value.length, kept: await addNotices(w.env.DB, value.map(n => ({ ...n, id: keyOf([b.id, n.url, n.title, n.summary ?? ''].join('\n')), source: b.id, fetchedAt }))), bytes: 0, newestAt: null, note: null };
  }),
}));
