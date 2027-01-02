// The official records as Market news shows them (INT-084, ADR-045): the office's own title, or our code's line from its figures, with the time and the way to the office. Worked out from the stored
// records each time, so one that its office changes is right here at once. No model is asked, and nobody chooses: what weighs enough is there. Pure.
import { london } from '../../run/schedule.ts';
import { OFFICES, economyTold, type MacroRow } from './figures.ts';
import { KEPT_OUT, NO_STOCKS, type Stocks } from './held.ts';
import { BODIES, LINE_FROM, READ, countOf, judged, keyOf, subjectOf } from './notices.ts';
import type { NoticeRow } from './store.ts';

/** `subject`: what it is known by, however often its page or its figure is changed. */
export interface Official { subject: string; source: string; office: string; title: string; url: string; at: string; names: string[]; weight: number; /** Its time is that of the page's last change, and it can be about something older. */ changed: boolean; /** Our own line, in place of a title that may point at a person. */ untitled: boolean }
export const newestFirst = (a: Official, b: Official): number => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.subject < b.subject ? -1 : 1);
/** So far back the page goes. */
export const SHOWN_DAYS = 7;
const DAY = 86_400_000;
/** What the newsroom made of the last days' records, by what each is known by (INT-086): those with an article, why the others have none, and how many of each. */
export interface Became { written: ReadonlySet<string>; refused: ReadonlyMap<string, string>; week: { articles: number; refused: { by: string; count: number }[] } }

/** The Federal Reserve's own list of its releases, as `page` of the register is for the others. */
const ITS_PAGE: Record<string, string> = { fed: 'https://www.federalreserve.gov/newsevents/pressreleases.htm' };
/** An office's own name, and never which of its feeds or sections it was: some of those say that it is a case. */
const officeOf = (source: string): string => OFFICES[source] ?? BODIES.find(b => b.id === source)!.name;
const published = (office: string): string => `${office.startsWith('HM ') ? '' : 'The '}${office} has published`;
/** Every line in place of a title ranks alike, so its place says nothing of what is behind it. */
const UNTITLED = 60;
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`);
/** A notice whose title isn't shown, because it may point at a person. Only what this line says of it ever leaves here. */
type Hidden = Pick<Official, 'subject' | 'source' | 'url' | 'at' | 'names' | 'changed'>;
/** Our own line in place of such a title: for one that names a stock of the list, and one together for all the others of an office and a day, which leads to the office's own list. */
function untitled(hidden: readonly Hidden[], stocks: Stocks): Official[] {
  const own = hidden.filter(h => h.names.length > 0), others = new Map<string, Hidden[]>();
  for (const h of hidden) if (h.names.length === 0) { const key = `${officeOf(h.source)} ${london(Date.parse(h.at)).date}`; others.set(key, [...(others.get(key) ?? []), h]); }
  return [
    ...own.map(h => ({ ...h, office: officeOf(h.source), title: `${published(officeOf(h.source))} a notice that names ${listed(h.names.map(stocks.called))}.`, weight: UNTITLED, untitled: true })),
    ...[...others].map(([key, all]) => {
      const { source, changed } = all[0]!, office = officeOf(source);
      return { subject: keyOf(key), source, office, title: `${published(office)} ${all.length === 1 ? 'a notice' : `${all.length} notices`} that Pentad doesn\u2019t show.`, url: ITS_PAGE[source] ?? BODIES.find(b => b.id === source)!.page, at: all.map(h => h.at).sort().at(-1)!, names: [], weight: UNTITLED, changed, untitled: true };
    }),
  ];
}

/** What weighs enough, the newest first, each by its title or by our line in its place, and how many others the same offices published (INT-085): too light, off the subject, in another language, withdrawn, or words that speak to a writer. */
export function officialAt({ rows, notices }: { rows: readonly MacroRow[]; notices: readonly NoticeRow[] }, asOf: string, stocks: Stocks = NO_STOCKS, read: readonly string[] = READ): { shown: Official[]; kept: number } {
  const within = SHOWN_DAYS * DAY, figures = economyTold(rows, asOf, SHOWN_DAYS), heavy = judged(notices, asOf, read, within, stocks).filter(n => n.weight >= LINE_FROM && n.kept !== KEPT_OUT[0]);
  const about = (n: (typeof heavy)[number]): Hidden => ({ subject: subjectOf(n.row), source: n.row.source, url: n.row.url, at: n.out, names: n.names, changed: n.body.dated === 'changed' }), fine = heavy.filter(n => n.kept === null);
  const hidden = [...heavy.filter(n => n.kept !== null).map(about), ...figures.untitled.map(({ subject, source, url, at }) => ({ subject, source, url, at, names: [], changed: false }))];
  const shown = [...figures.told.map(f => ({ ...f, office: officeOf(f.source), names: [], changed: false, untitled: false })), ...fine.map(n => ({ ...about(n), office: n.body.name, title: n.row.title.trim(), weight: n.weight, untitled: false })), ...untitled(hidden, stocks)];
  return { shown: shown.sort(newestFirst), kept: figures.kept + countOf(notices, asOf, read, within) - heavy.length };
}
