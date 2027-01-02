// What becomes of an article when a record behind it is changed (INT-076). The article itself is never touched: a row of its own says what changed. A figure that the office revises with its
// next release was right when it was told: the article stays, and says so at its head. Any other change corrects the release itself: is it what the article was about, the article is withdrawn
// and its text no longer shown; is it a figure beside that, a note stands with it. Pure.
import { london } from '../../run/schedule.ts';
import { OFFICES, estimateOf, whenOf, type MacroRow } from '../official/figures.ts';
import { MONTHS, inWords } from '../official/words.ts';
import { DUE, SERIES, figureOf } from './economy.ts';
import type { NewsSheet } from './facts.ts';

export interface Note { /** Made of the article and the new record, so that the same change is noted once. */ id: string; article_id: string; state: 'correction' | 'withdrawn'; text: string; record: string }

/** How such a note begins. The page and the lists know a revised article by it. */
export const REVISED = 'Since revised: ';
/** Did the new figure come with the office's next release? A month's does when a month that nobody had yet came in the same answer, a quarter's when the title says that it is a later estimate. A yield is never revised so. Whatever can't be told from the records is a correction. */
function withNextRelease(old: MacroRow, now: MacroRow, rows: readonly MacroRow[]): boolean {
  const { cadence } = SERIES[old.series]!, its = rows.filter(r => r.series === old.series && r.state === 'out');
  if (cadence === 'quarter') { const [was, is] = [estimateOf(old.title), estimateOf(now.title)]; return was !== null && is !== null && is > was && now.at > old.at; }
  return cadence === 'month' && its.some(r => r.fetchedAt === now.fetchedAt && its.every(x => x.fetchedAt >= now.fetchedAt || x.period < r.period));
}

/** `told`: the lines the article names. `rows`: every record known by now, old and new. */
export function correctionsOf(sheet: Pick<NewsSheet, 'id' | 'as_of' | 'facts' | 'lead'>, told: ReadonlySet<string>, rows: readonly MacroRow[]): Note[] {
  const byId = new Map(rows.map(r => [r.id, r])), out = new Map<string, Note>(), rests = new Set([...sheet.lead, ...sheet.facts.filter(f => told.has(f.id)).flatMap(f => f.rests)]);
  const put = (old: MacroRow, record: string, text: string): void => { const stays = text.startsWith(REVISED) || !sheet.lead.includes(old.id), id = `${sheet.id}:${record}`; if (!out.has(id)) out.set(id, { id, article_id: sheet.id, state: stays ? 'correction' : 'withdrawn', text, record }); };
  for (const id of rests) {
    const old = byId.get(id);
    if (!old) continue; // older than what is looked at
    const office = `The ${OFFICES[old.source]!}`;
    if (old.state === 'out') {
      const now = rows.filter(r => r.series === old.series && r.period === old.period && r.state === 'out' && r.fetchedAt > sheet.as_of && r.value !== old.value).reduce<MacroRow | null>((a, b) => (a && a.fetchedAt >= b.fetchedAt ? a : b), null), was = figureOf(old), is = now && figureOf(now);
      if (!now || !was || !is || was.value === is.value) continue;
      const minus = (f: { value: bigint; text: string }): string => `${f.value < 0n ? '\u2212' : ''}${f.text}`, name = { us_cpi: 'inflation', us_payrolls: 'new jobs', us_unemployment: 'unemployment', us_gdp: 'growth' }[old.series] ?? `the ${SERIES[old.series]!.name} yield`;
      const what = `${name} ${SERIES[old.series]!.cadence === 'day' ? 'on' : 'in'} ${inWords(whenOf(old.period)!)}`, change = `from ${minus(was)} to ${minus(is)}`, day = london(Date.parse(now.at)).date;
      put(old, now.id, withNextRelease(old, now, rows) ? `${REVISED}${what} ${change}, ${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]!}` : `${office} has changed its figure for ${what}: ${change}.`);
    } else if (old.state === 'due' && DUE[old.series]) {
      // The office's last word on its days before this one came. What it says afterwards is about the next time.
      const answers = rows.filter(r => r.source === old.source && r.state === 'due' && r.fetchedAt > sheet.as_of && r.fetchedAt < old.at), last = answers.reduce((a, r) => (r.fetchedAt > a ? r.fetchedAt : a), ''), its = answers.filter(r => r.fetchedAt === last && r.series === old.series);
      if (!last || its.some(r => r.at === old.at)) continue;
      const next = its.sort((a, b) => (a.at < b.at ? -1 : 1))[0], { date, time } = london(Date.parse(next?.at ?? old.at));
      put(old, next?.id ?? `${old.source}:${old.series}:gone:${last}`, next ? `${office} has moved this: ${DUE[old.series]!.short} is now due on ${inWords(date)} at ${time} UK time.` : `${office} no longer has this on its calendar: ${DUE[old.series]!.short}.`);
    }
  }
  return [...out.values()];
}
