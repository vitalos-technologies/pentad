// What works on what was read (docs/36-intelligence.md section 1): jobs like those of the sources, and after them in a turn. Every hour the stories, the
// readings, the analyst and the alerts; after an evening the two portfolios and the day's brief. Each is a slot of its own: one that fails stops no other,
// is written down, and is tried again in the same hour (INT-002, INT-003).
import { newsroom, on, quiet } from '../../../../config/intelligence.json';
import { agentDeps } from '../agents/deps.ts';
import type { Env } from '../env.ts';
import type { StepResult } from '../pipeline/run.ts';
import { fromLondon } from '../providers/zones.ts';
import { london } from '../run/schedule.ts';
import { theAccount } from '../storage/account.ts';
import { countAlerts, tellAlerts } from './alerts.ts';
import { analystJob, marketBrief, type AnalystDeps } from './analyst/job-analyst.ts';
import { askManagerB } from './analyst/manager-b.ts';
import type { Job, Result, Work } from './job.ts';
import { readingsJob } from './job-readings.ts';
import { shadowJob } from './job-shadow.ts';
import { linksOf } from './links.ts';
import { newsroomJob } from './newsroom/job-newsroom.ts';
import { BODIES, mayRead } from './newsroom/notices.ts';
import { noticeJobs } from './official/job.ts';
import type { Slot } from './slots.ts';
import { writeStories } from './store-stories.ts';

const HOUR = 3_600_000;
/** An hour that was missed is not made up: the next one says how things stand. */
export const thisHour = (now: number): Slot[] => { const due = Math.floor(now / HOUR) * HOUR; return [{ id: new Date(due).toISOString().slice(0, 13), due, until: due + HOUR }]; };
/** Once for each evening of London, from a time after it until the next one begins. */
export const afterEvening = (from: string) => (now: number): Slot[] => [now - 24 * HOUR, now].map(t => london(t).date).map(day => {
  const due = Date.parse(fromLondon(day, from)); return { id: day, due, until: Date.parse(fromLondon(london(due + 24 * HOUR).date, quiet.from)) };
});

const said = ({ items, dropped, note }: Pick<StepResult, 'items' | 'dropped' | 'note'>): Result => ({ items: items + dropped, kept: items, bytes: 0, newestAt: null, note });
const at = (w: Work): string => new Date(w.now()).toISOString();
/** Days before the engine began, that are counted in one hour. Ten times 72 hours are all of them. */
const PAST_AT_ONCE = 10;

const readings: Job = {
  source: 'readings', slots: thisHour, most: 1, work: async w => {
    for (let k = 1, left = true; left && k <= PAST_AT_ONCE; k++) left = await w.step(`stories ${k}`, async () => (await writeStories(w.env.DB, at(w))).left);
    return w.step('worked out', async () => said(await readingsJob(w.env, at(w))));
  },
};
const analyst = (deps: (env: Env) => AnalystDeps): Job => ({ source: 'analyst', slots: thisHour, most: 1, work: w => w.step('asked', async () => said(await analystJob(w.env, at(w), deps(w.env)))) });
const alerts: Job = {
  source: 'alerts', slots: thisHour, most: 1, work: w => w.step('told', async () => {
    const account = await theAccount(w.env.DB), { told, phone } = account === null ? { told: 0, phone: 0 } : await tellAlerts(w.env, account, at(w));
    return said({ items: told, dropped: 0, note: phone ? `${phone} to the phone` : null });
  }),
};
/** Before they are switched on: what would be told is written down and sent to nobody. */
const counted: Job = {
  source: 'alerts_counted', slots: thisHour, most: 1, work: w => w.step('counted', async () => {
    const account = await theAccount(w.env.DB), { told, note } = account === null ? { told: 0, note: null } : await countAlerts(w.env, account, at(w));
    return said({ items: told, dropped: 0, note });
  }),
};
const portfolios = (deps: (env: Env) => AnalystDeps): Job => ({ source: 'portfolios', slots: afterEvening(quiet.to), most: 1, work: w => w.step('played', async () => said(await shadowJob(w.env, (run, sheet) => askManagerB(w.env, run, sheet, deps(w.env))))) });
/** Not before a quarter past eleven, and never while the evening run is still at work. The slot says whose evening it is: after midnight the clock doesn't. */
const brief = (deps: (env: Env) => AnalystDeps): Job => ({ source: 'brief', slots: afterEvening('23:15'), most: 1, work: (w, day) => w.step('asked', async () => said(await marketBrief(w.env, at(w), deps(w.env), day))) });

const depsOf = (env: Env): AnalystDeps => ({ ...agentDeps(env), linksOf });
/** `deps`: the model that answers, but for a test's. */
export const lookJobs = (deps: (env: Env) => AnalystDeps = depsOf): Job[] => [...(on.readings ? [readings] : []), ...(on.shadow ? [portfolios(deps)] : []), ...(on.analyst ? [analyst(deps), brief(deps)] : []), ...(on.alerts ? [alerts] : on.alerts_counted ? [counted] : []), ...(on.newsroom ? [...noticeJobs(BODIES.filter(b => b.class === 'outlet' && mayRead(b, newsroom))), newsroomJob(deps)] : [])];
