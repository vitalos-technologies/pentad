// The newsroom at work (INT-074, docs/37-newsroom.md section 5): once an hour, beside the engine's other jobs and after them. First it holds what is published against the records; then it
// writes what is worth writing, and last it puts what is ready into an edition. Each article is a step of its own, so one that fails takes no other with it, and one that is there is never written twice.
import config from '../../../../../config/intelligence.json';
import registerFile from '../../../../../config/intel-sources.json';
import words from '../../../../../scripts/banned_words.yaml';
import type { Clock } from '../../agents/ask.ts';
import type { Meter } from '../../agents/meter.ts';
import type { Model } from '../../agents/model.ts';
import type { Models } from '../../agents/setups.ts';
import type { Env } from '../../env.ts';
import { logWarning } from '../../log.ts';
import { london } from '../../run/schedule.ts';
import { misfitsOf } from '../matcher.ts';
import type { MacroRow } from '../official/figures.ts';
import { stocksOf } from '../official/stocks.ts';
import { noticesAsOf, type NoticeRow } from '../official/store.ts';
import { ARTICLES, NEWSROOM, newsroomMeter, type Part } from '../analyst/budget.ts';
import { Failed, Later, type Job, type Work } from '../job.ts';
import { isQuiet, type Slot } from '../slots.ts';
import { Article } from './answer.ts';
import { checkArticle } from './check.ts';
import { bannedFrom } from './text.ts';
import { correctionsOf, type Note } from './corrections.ts';
import { economyCandidates, type Candidate } from './economy.ts';
import type { NewsSheet } from './facts.ts';
import { BODIES, asRegister, mayRead, noticeCandidates, noticeLines, noticeNotes } from './notices.ts';
import { choose } from './plan.ts';
import { pressCandidates } from './press.ts';
import { VERSION } from './prompt.ts';
import { addArticle, addNotes, decide, drop, linesOf, macroRowsAsOf, publishedArticles, triedSince, waiting, watched, type Decision, type Waiting } from './store.ts';
import { chiefEditor, writeArticle } from './write.ts';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, BANNED = bannedFrom(words), register = asRegister(registerFile), SOURCES: readonly string[] = config.newsroom.sources;
/** The bodies whose notices are read, by their own terms and by the two switches. Nothing else is asked for, and nothing else can get on a sheet. */
const NOTICES: readonly string[] = BODIES.filter(b => mayRead(b, config.newsroom)).map(b => b.id), ALLOWED = [...SOURCES, ...NOTICES];
/** An article may take as long as six calls do, one after another: the writer's two, and two of the editors after each. None is begun that could still be at work when the evening has the time to itself. */
const AT_MOST_MS = 10 * MINUTE;
/** An article that has waited so long for an edition is no news any more. */
const TOO_LATE_MS = 6 * HOUR;
export interface NewsroomDeps { model: Model; models: Models; clock?: Clock; meter?: (db: D1Database, day: string, part?: Part) => Meter }
const realClock: Clock = { now: () => Date.now(), sleep: ms => new Promise(done => { setTimeout(done, ms); }) };

/** Half past every hour: the offices are read at ten past, and the turn after that has stored them. */
export const halfPast = (now: number): Slot[] => { const due = Math.floor((now - 30 * MINUTE) / HOUR) * HOUR + 30 * MINUTE; return [{ id: new Date(due).toISOString().slice(0, 16), due, until: due + HOUR }]; };

/** Everything that could be written about at a moment. The same moment gives the same answer. */
export async function candidatesAt(db: D1Database, asOf: string): Promise<Candidate[]> {
  const [rows, notices, misfits] = await Promise.all([macroRowsAsOf(db, asOf, SOURCES), noticesAsOf(db, asOf, NOTICES), misfitsOf(db)]);
  const stocks = stocksOf(misfits);
  return [...economyCandidates(rows, asOf, register, ALLOWED, hours => noticeLines(notices, asOf, ALLOWED, hours, stocks)), ...noticeCandidates(notices, asOf, register, ALLOWED, stocks), ...pressCandidates(notices, asOf, register, ALLOWED, stocks)];
}
/** What is written about, the weightiest first. */
export const toWrite = async (db: D1Database, asOf: string): Promise<Candidate[]> => choose(await candidatesAt(db, asOf), await triedSince(db, london(Date.parse(asOf) - 10 * DAY).date), london(Date.parse(asOf)).date, config.newsroom.a_day, config.newsroom.notices_a_day);

/** Every record behind an article, as it stands now. */
interface Records { rows: readonly MacroRow[]; notices: readonly NoticeRow[] }
const recordsAt = async (db: D1Database, asOf: string): Promise<Records> => { const [rows, notices] = await Promise.all([macroRowsAsOf(db, asOf, SOURCES), noticesAsOf(db, asOf, NOTICES)]); return { rows, notices }; };
const changed = (sheet: NewsSheet, told: ReadonlySet<string>, { rows, notices }: Records): Note[] => [...correctionsOf(sheet, told, rows), ...noticeNotes(sheet, told, notices)];
export async function correct(db: D1Database, asOf: string): Promise<number> {
  const now = await recordsAt(db, asOf);
  return addNotes(db, (await watched(db, asOf)).flatMap(({ sheet, told }) => changed(sheet, told, now)), asOf);
}

type Done = 'written' | 'dropped' | 'budget' | 'error' | 'there already';
async function one(env: Env, c: Candidate, deps: NewsroomDeps): Promise<Done> {
  const clock = deps.clock ?? realClock, { sheet } = c;
  if ((await triedSince(env.DB, c.day)).some(t => t.id === sheet.id)) return 'there already';
  const got = await writeArticle(sheet, BANNED, { model: deps.model, models: deps.models, clock, meter: () => (deps.meter ?? newsroomMeter)(env.DB, london(clock.now()).date, ARTICLES) }), made = { sheet, day: c.day, model: deps.models.manager, prompt: VERSION };
  if (got.is === 'not now') return got.why;
  const at = new Date(clock.now()).toISOString();
  if (got.is === 'dropped') {
    logWarning('newsroom', { note: 'an article was dropped: intel_news_drops says by whom and why' });
    await drop(env.DB, { ...made, ...got.of, at });
    return 'dropped';
  }
  await addArticle(env.DB, { ...made, ...got.of, significance: c.significance, graphics: c.graphics, sources: c.sources, names: c.names ?? [], editor: deps.models.research, at });
  return 'written';
}

/** What code finds wrong with an article as it lies in the database, the moment before it comes out. */
function wrongNow(w: Waiting, records: Records, now: number): string | null {
  const sheet = JSON.parse(w.sheet) as NewsSheet, article = Article.safeParse(JSON.parse(w.body));
  if (now - Date.parse(w.written_at) > TOO_LATE_MS) return 'it has waited too long';
  if (!article.success) return 'it cannot be read';
  const [first] = checkArticle(article.data, sheet, BANNED);
  return first?.why ?? (changed(sheet, linesOf(article.data), records).length ? 'a record behind it was changed' : null);
}
/** The last two layers: code once more over the whole of every article that waits, and the chief editor over all of them together. */
export async function edition(db: D1Database, id: string, deps: NewsroomDeps): Promise<{ published: number; dropped: number } | 'budget' | 'error'> {
  const clock = deps.clock ?? realClock, now = clock.now(), asOf = new Date(now).toISOString(), records = await recordsAt(db, asOf), all = (await waiting(db)).map(w => ({ w, wrong: wrongNow(w, records, now) }));
  const no = (article_id: string, layer: Decision['layer'], why: string): Decision => ({ article_id, verdict: 'dropped', place: null, layer, why }), refused = all.flatMap(({ w, wrong }) => (wrong === null ? [] : [no(w.id, 'code again', wrong)])), ready = all.filter(x => x.wrong === null).map(({ w }) => ({ id: w.id, kind: w.kind, article: JSON.parse(w.body) as Article }));
  await decide(db, id, refused, asOf);
  if (!ready.length) return { published: 0, dropped: refused.length };
  const out = (await publishedArticles(db, { asOf, most: 12 })).filter(a => !a.revised).map(a => a.title), got = await chiefEditor(id, ready, out, { model: deps.model, models: deps.models, clock, meter: () => (deps.meter ?? newsroomMeter)(db, london(clock.now()).date, NEWSROOM) });
  if ('why' in got) return got.why;
  await decide(db, id, [...got.publish.map((article_id, k): Decision => ({ article_id, verdict: 'published', place: k + 1, layer: 'chief editor', why: null })), ...got.drop.map(d => no(d.id, 'chief editor', d.why))], new Date(clock.now()).toISOString());
  return { published: got.publish.length, dropped: refused.length + got.drop.length };
}

export const newsroomJob = (deps: (env: Env) => NewsroomDeps): Job => ({
  source: 'newsroom', slots: halfPast, most: 1, work: async (w: Work, slot) => {
    const notes = await w.step('held against the records', () => correct(w.env.DB, new Date(w.now()).toISOString()));
    const { asOf, ids } = await w.step('what to write', async () => { const asOf = new Date(w.now()).toISOString(); return { asOf, ids: (await toWrite(w.env.DB, asOf)).map(c => c.sheet.id) }; }), all: Done[] = [];
    for (const id of ids) {
      all.push(await w.step(id, async () => {
        if (isQuiet(w.now() + AT_MOST_MS)) throw new Later();
        // A step keeps no more than the id: the sheet is built again from the same rows as of the same moment.
        const c = (await candidatesAt(w.env.DB, asOf)).find(x => x.sheet.id === id);
        return c ? one(w.env, c, deps(w.env)) : 'error' as const;
      }));
      if (all.at(-1) === 'budget') break; // the next one would not get it either
    }
    const came = await w.step('edition', async () => { if (isQuiet(w.now() + AT_MOST_MS)) throw new Later(); return edition(w.env.DB, slot, deps(w.env)); }), count = (d: Done): number => all.filter(x => x === d).length;
    if (count('error')) throw new Failed(`${count('error')} of ${ids.length} articles got no answer`);
    if (came === 'error') throw new Failed('the chief editor gave no answer');
    const { published, dropped } = came === 'budget' ? { published: 0, dropped: 0 } : came, no = count('dropped') + dropped;
    const said = [no ? `${no} dropped` : '', count('budget') || came === 'budget' ? 'the day\'s money is used up' : '', notes ? `${notes} corrected` : ''].filter(Boolean).join(', ');
    return { items: all.length, kept: published, bytes: 0, newestAt: null, note: said || null };
  },
});
