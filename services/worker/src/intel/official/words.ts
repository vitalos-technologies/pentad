// Words, names and times, as plain code reads and writes them. Pure.
/** The words of a text, small and without their signs. A figure is one word with its unit. */
export const wordsOf = (text: string): string[] => text.normalize('NFKC').toLowerCase().replace(/(?<=\p{L})['\u2019]s\b|(?<=s)['\u2019](?!\p{L})/gu, '').replace(/['\u2018\u2019]/g, '').match(/[$\u00a3\u20ac]?\p{N}+(?:[.,]\p{N}+)*%?|(?:\p{L}\.){2,}|[\p{L}\p{N}]+/gu)?.map(w => w.replace(/(?<=\p{L})\./gu, '')) ?? [];
/** Words with a capital, next to each other as one name. */
export const namesIn = (text: string): { name: string; at: number }[] => [...text.matchAll(/(?<![\p{L}\p{N}])(?:\p{Lu}[\p{L}\p{N}.&'\u2019-]*)(?:\s+(?:(?:of|the|and|for|de|van|von) )?\p{Lu}[\p{L}\p{N}.&'\u2019-]*)*/gu)].map(m => ({ name: m[0].replace(/['\u2019]s?$|[.,]$/, ''), at: m.index }));

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const NTH = ['first', 'second', 'third', 'fourth'];
export const weekdayOf = (day: string): string => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
/** "December 2026", "the third quarter of 2026", "Tuesday 29 December 2026". */
export function inWords(when: string): string {
  const [y, m, d] = when.split('-');
  if (m!.startsWith('Q')) return `the ${NTH[Number(m!.slice(1)) - 1]!} quarter of ${y!}`;
  return d === undefined ? `${MONTHS[Number(m) - 1]!} ${y!}` : `${weekdayOf(when)} ${Number(d)} ${MONTHS[Number(m) - 1]!} ${y!}`;
}
