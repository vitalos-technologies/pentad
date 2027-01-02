// The official records as Market news shows them (INT-084, ADR-045): the office's own title, or our code's line from its figures, with the time and the way to the office. Worked out from the stored
// records each time, so one that its office changes is right here at once. No model is asked, and nobody chooses: what weighs enough is there. Pure.
import { economyTold, type MacroRow } from './figures.ts';
import { LINE_FROM, READ, judged, keyOf } from './notices.ts';
import type { Stocks } from './stocks.ts';
import type { NoticeRow } from './store.ts';

/** `subject`: what it is known by, however often its page or its figure is changed. */
export interface Official { subject: string; source: string; title: string; url: string; at: string; names: string[]; weight: number }
/** So far back the page goes. */
export const SHOWN_DAYS = 7;
const DAY = 86_400_000;
export const subjectOf = (r: Pick<NoticeRow, 'source' | 'url'>): string => keyOf(`${r.source} ${r.url}`);

/** What weighs enough, the newest first, and how many of those the rules keep off the page (INT-085). */
export function officialAt({ rows, notices }: { rows: readonly MacroRow[]; notices: readonly NoticeRow[] }, asOf: string, stocks?: Stocks, read: readonly string[] = READ): { shown: Official[]; kept: number } {
  const figures = economyTold(rows, asOf, SHOWN_DAYS), heavy = judged(notices, asOf, read, SHOWN_DAYS * DAY, stocks).filter(n => n.weight >= LINE_FROM), fine = heavy.filter(n => n.kept === null);
  const shown = [...figures.told.map(f => ({ ...f, names: [] })), ...fine.map(n => ({ subject: subjectOf(n.row), source: n.row.source, title: n.row.title.trim(), url: n.row.url, at: n.out, names: n.names, weight: n.weight }))];
  return { shown: shown.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.subject < b.subject ? -1 : 1)), kept: figures.kept + heavy.length - fine.length };
}
