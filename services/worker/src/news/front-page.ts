// Screen 07 (APP-108, APP-305, ADR-040): the outlets' own feeds and what came with the evening run, put together by subject or as one section's list, and Pentad's own articles and the official records by themselves. Nothing of
// an outlet leaves this page: no agent, no evening run, no news brake, no reading and no order asks for it (CMP-015), and no table holds it.
import type { News, NewsItem } from '@pentad/shared/schemas';
import { editionOf, listOf } from '@pentad/core/news/edition';
import { SUBJECTS, subjectOf, type Subject } from '@pentad/shared/news-subjects';
import type { Env } from '../env.ts';
import { matcher, misfitsOf } from '../intel/matcher.ts';
import { officialNews } from '../intel/official/read.ts';
import { becameOf, publishedCards } from '../intel/newsroom/read.ts';
import { heldNames, named, shownNames } from '../storage/names.ts';
import { watchedNames } from '../storage/watchlist.ts';
import { MOST_NAMES, storedStories, usedBy, type Reader } from '../storage/read-news.ts';
import { beside, waitingNames } from './beside.ts';
import { byDay } from './by-day.ts';
import { outletsNow, type Asking, type Told } from './kept.ts';

const SHOWN = 30, ARTICLES = 3;
/** Each story is held against the others to find the same one twice, so there is an end to how many: those about the Owner's names first. */
const MOST_STORED = 300;
const mine = (n: NewsItem): number => Number(n.names.some(x => x.mine));

/** An outlet's stories, each with the stocks it is about by the engine's own rules (docs/36-intelligence.md section 3) and only where those are sure, the Owner's first. No model reads a headline, and nobody judges one. */
const itemsOf = ({ outlet, stories }: Told, { names, held, own }: Reader, misfits: ReadonlySet<string>): NewsItem[] => stories.map(s => ({
  id: s.url, kind: 'outlet', source: outlet.name, outlet: outlet.id, also: [], published_at: s.at, headline: s.title, standfirst: null, url: s.url, page: null, image: null, used_by: null, reading: null, saved: null,
  names: matcher.match({ title: s.title, url: s.url, site: outlet.hosts[0] ?? '', organisations: [], themes: [] }, misfits).filter(m => m.state === 'counts' && names.get(m.symbol)?.current)
    .map(({ symbol }) => ({ ...named(names, symbol), held: held.has(symbol), mine: own.includes(symbol), colour: null, change_bps: null })).sort((a, b) => Number(b.mine) - Number(a.mine)).slice(0, MOST_NAMES),
}));

/** A section that isn't there is All, such as an outlet that was switched off or has nothing to show while its list was open. */
export async function frontPage(env: Env, accountId: string, wanted: string, now: string, asking: Asking & { alpaca?: boolean } = {}): Promise<Omit<News, 'as_of' | 'mode' | 'sample'>> {
  const db = env.DB, [names, held, pinned, waiting] = await Promise.all([shownNames(db), heldNames(db, accountId), watchedNames(db, accountId), waitingNames(db, accountId, env.TRADING_MODE, now)]), ms = Date.parse(now);
  const [{ waits, told }, alpaca, articles, { official, any: records }] = await Promise.all([outletsNow(env, ms, asking), byDay(env, [...names.values()].filter(n => n.current).map(n => n.symbol), ms, asking), publishedCards(db, { asOf: now, most: wanted === 'pentad' ? SHOWN : ARTICLES }), becameOf(db, now).then(became => officialNews(db, now, wanted === 'official', became))]);
  const tab = ['names', ...SUBJECTS, 'saved', ...(articles.length > 0 ? ['pentad'] : []), ...(records ? ['official'] : []), ...told.map(t => t.outlet.id)].includes(wanted) ? wanted : 'all', reader: Reader = { accountId, names, held, own: [...new Set([...pinned, ...held, ...waiting])] };
  const misfits = told.length > 0 ? await misfitsOf(db) : new Set<string>();
  const stored = (await storedStories(db, reader, 'recent', now, alpaca?.stories)).sort((a, b) => mine(b) - mine(a)).slice(0, MOST_STORED), stories = [...told.flatMap(t => itemsOf(t, reader, misfits)), ...stored];
  const from = new Map(told.map(t => [t.outlet.id, t.outlet]));
  // What a wire tells is of a company where its words say nothing else: it has no list of its own to stand in.
  const subjects = new Map(stories.map(n => { const outlet = from.get(n.outlet ?? ''); return [n.id, subjectOf({ headline: n.headline, url: n.url, site: outlet?.site ?? null, stock: n.names.length > 0, coin: outlet?.coins === true || (n.names.length > 0 && n.names.every(x => names.get(x.symbol)?.crypto)) }) ?? (outlet ? null : 'companies' as const)]; }));
  const subject = (n: NewsItem): Subject | null => subjects.get(n.id) ?? null, some = new Set(subjects.values());
  const edition = tab === 'all' ? editionOf(stories, SUBJECTS, subject, now) : null;
  if (edition?.lead?.outlet === null) edition.lead.used_by = await usedBy(env, accountId, edition.lead);
  const list = ['all', 'pentad', 'official'].includes(tab) ? [] : tab === 'saved' ? await storedStories(db, reader, 'saved', now) : listOf(stories, tab, SUBJECTS, subject, now).slice(0, SHOWN);
  // An outlet's own list is lines: no room for a reading. Nor is there any under the subjects.
  const rows = edition ? [...(edition.lead ? [edition.lead] : []), ...edition.yours] : told.some(t => t.outlet.id === tab) ? [] : list;
  const credit = await beside(db, rows, edition ? edition.subjects.flatMap(s => [s.first, ...s.next]) : rows.length ? [] : list, now);
  return {
    tab, waits: waits || alpaca?.waits === true, alpaca: alpaca && { at: alpaca.at, state: alpaca.state }, pentad: tab === 'all' || tab === 'pentad' ? articles : [],
    sections: ['names', ...(articles.length > 0 ? ['pentad' as const] : []), ...(records ? ['official' as const] : []), ...SUBJECTS.filter(s => some.has(s) || tab === s)],
    outlets: told.map(({ outlet: { id, name, initials, cover, site }, at, state, stories: all }) => ({ id, name, initials, cover, site, at, state, stories: all.length })), edition, list, credit,
    official: tab === 'all' || tab === 'official' ? official : { records: [], credits: [], kept_out: null, week: null },
  };
}
