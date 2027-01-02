// The official records for Market news (INT-084, INT-085, ADR-045). Read from what is stored: nobody is asked when the page is opened.
import type { IntelSources, News } from '@pentad/shared/schemas';
import { on } from '../../../../../config/intelligence.json';
import { london } from '../../run/schedule.ts';
import { misfitsOf } from '../matcher.ts';
import { creditsOf } from '../source-states.ts';
import { BODIES, READ } from './notices.ts';
import { SHOWN_DAYS, newestFirst, officialAt, type Became, type Official } from './official.ts';
import { stocksOf } from './stocks.ts';
import { noticesAsOf, shownMacroRows } from './store.ts';

/** On the front page, and in the section. */
const FIRST = 4, MOST = 100;
/** Each once, however many of an office's feeds are behind the page. */
const creditsFor = (ids: readonly string[]): News['official']['credits'] => { const all = [...creditsOf(ids), ...BODIES.filter(b => ids.includes(b.id)).map(b => ({ text: b.credit, url: b.terms }))]; return all.filter((c, k) => all.findIndex(x => x.text === c.text) === k); };

const NONE: News['official'] = { records: [], credits: [], kept_out: null, week: null };
/**
 * On the front page up to four of the newest day, the weightiest; `whole`: all of them. The newest first. Our line in place of a title is on the front page only when it names a stock. `any`: whether the section has anything, though it be only how many aren't shown.
 * `became`: with the newsroom on, a record that has an article leaves the front page to it, and one that was refused says why.
 */
export async function officialNews(db: D1Database, asOf: string, whole: boolean, became: Became | null = null): Promise<{ official: News['official']; any: boolean }> {
  if (!on.official) return { official: NONE, any: false };
  const since = new Date(Date.parse(asOf) - SHOWN_DAYS * 86_400_000).toISOString(), [rows, notices, misfits] = await Promise.all([shownMacroRows(db, asOf, since), noticesAsOf(db, asOf, READ), misfitsOf(db)]);
  const { shown, kept } = officialAt({ rows, notices }, asOf, stocksOf(misfits)), day = (o: Official): string => london(Date.parse(o.at)).date;
  const first = (): Official[] => shown.filter(o => !became?.written.has(o.subject) && !(o.untitled && o.names.length === 0)).sort((a, b) => (day(a) === day(b) ? b.weight - a.weight : day(a) < day(b) ? 1 : -1)).slice(0, FIRST).sort(newestFirst), some = whole ? shown.slice(0, MOST) : first();
  return { any: shown.length + kept > 0, official: {
    records: some.map(o => ({ id: o.subject, office: o.office, title: o.title, url: o.url, at: o.at, changed: o.changed, names: o.names, untitled: o.untitled, refused: (whole && !o.untitled && became?.refused.get(o.subject)) || null })),
    credits: creditsFor(some.map(o => o.source)), kept_out: whole ? kept + shown.length - some.length : null, week: whole && became ? became.week : null,
  } };
}

/** How each office answered the last time, for Sources: once for each, however many feeds it has, and the one that stands worst speaks. */
export async function officesNow(db: D1Database, asOf: string): Promise<IntelSources['headlines']> {
  if (!on.official) return [];
  const last = new Map((await db.prepare(`SELECT source, MAX(CASE WHEN ok = 1 THEN finished_at END) AS at, MAX(finished_at) AS tried FROM intel_fetches WHERE source IN (SELECT 'notices:' || value FROM json_each(?1)) AND started_at BETWEEN ?2 AND ?3 GROUP BY source`)
    .bind(JSON.stringify(READ), new Date(Date.parse(asOf) - 7 * 86_400_000).toISOString(), asOf).all<{ source: string; at: string | null; tried: string }>()).results.map(r => [r.source.slice('notices:'.length), r]));
  const read = BODIES.filter(b => READ.includes(b.id));
  return [...new Set(read.map(b => b.name))].map(name => {
    const feeds = read.filter(b => b.name === name).map(b => ({ id: b.id, now: last.get(b.id) })), id = feeds[0]!.id, asked = feeds.flatMap(f => (f.now ? [f.now] : []));
    return { id, name, state: asked.length < feeds.length ? 'not_asked' : asked.every(a => a.at === a.tried) ? 'ok' : 'silent', at: asked.map(a => a.at).sort()[0] ?? null };
  });
}
