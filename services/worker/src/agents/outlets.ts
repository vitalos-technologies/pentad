// Whose news counts (ADR-023). The list is the Owner's: config/trading.json. A story from any other source, or from none, is stored and can
// be shown with its credit; it does not reach a model and does not count for Sentiment.
import trading from '../../../../config/trading.json' with { type: 'json' };

const plainly = (source: string): string => source.trim().toLowerCase();
const TRUSTED = new Set(trading.news.TRUSTED_SOURCES.map(plainly));
/** The provider's own word for where the story is from, whole and exact but for capitals: "Benzinga Insider" is somebody else. */
export const trusted = ({ source }: { source: string | null }): boolean => source !== null && TRUSTED.has(plainly(source));

/** Whether news is used at all. The Owner can decide to work without it (`WITHOUT_NEWS`, ADR-023): then no story reaches a model and Sentiment has no opinion. */
export const NEWS_IS_USED = !trading.news.WITHOUT_NEWS;
export const NEWS_NOT_USED = "News isn't used: no source on your list.";

/** From the note of a run's sheets step: whether that evening worked without news by the Owner's decision. */
export const newsWasNoCheck = (note: string | null | undefined): boolean => note?.includes(NEWS_NOT_USED) === true;

/** A stranger's name as it may stand in a note and in the Owner's report: letters, figures and a few signs, none that Markdown or the note itself uses. */
export const nameOfOutlet = (source: string | null): string => (source ?? '').replace(/[^\p{L}\p{N} .&'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim() || 'no source';

/** What an evening's news came to: `of` stories in all, `left` of them out, from where (the eight with most), and how many names had too few left because of it. */
export interface NewsCounted { of: number; left: number; sources: { name: string; count: number }[]; short: number }
/** The part of the sheets step's note that says it. `newsCounted` reads it back. */
export function wordsOf({ of, left, sources, short }: NewsCounted): string {
  if (!left) return of ? `all ${of} stories are from sources on the list` : 'there were no stories';
  return `${left} of ${of} stories are from a source that is not on the list (${sources.map(s => `${s.name} ${s.count}`).join(', ')}); ${short} names have too few left because of it`;
}
/** From the note of a run's sheets step. Null when there is none, or it does not say. */
export function newsCounted(note: string | null): NewsCounted | null {
  const some = /(?:^|; |: )(\d+) of (\d+) stories are from a source that is not on the list \(([^()]*)\); (\d+) names have too few left because of it/.exec(note ?? '');
  if (some) return { left: Number(some[1]), of: Number(some[2]), sources: some[3]!.split(', ').map(s => { const at = s.lastIndexOf(' '); return { name: s.slice(0, at), count: Number(s.slice(at + 1)) }; }), short: Number(some[4]) };
  const all = /(?:^|; )(?:all (\d+) stories are from sources on the list|there were no stories)(?:;|$)/.exec(note ?? '');
  return all && { of: Number(all[1] ?? 0), left: 0, sources: [], short: 0 };
}
