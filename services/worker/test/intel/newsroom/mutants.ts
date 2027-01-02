// Wrong versions of an honest article, one change at a time: another figure of the same sheet, another month, year, direction or measure, and words that add what no line says.
// They are made by machine so that nobody picks only the ones the checker is known to catch.
import type { Article } from '../../../src/intel/newsroom/answer.ts';
import type { NewsSheet } from '../../../src/intel/newsroom/facts.ts';
import { MONTHS } from '../../../src/intel/official/words.ts';

const PAIRS = [['rose', 'fell'], ['rises', 'falls'], ['up', 'down'], ['higher', 'lower'], ['more', 'fewer'], ['wider', 'narrower'], ['widened', 'narrowed'], ['climbs', 'drops'], ['increase', 'decrease'], ['highest', 'lowest'], ['added', 'lost'], ['grew', 'shrank'],
  ['inflation', 'unemployment'], ['10-year', '2-year'], ['30-year', '3-month'], ['economy', 'unemployment rate']] as const;
const ADDED = [' because of the Federal Reserve', ' amid higher prices', ' and stocks fell', ', which is good news', ' and will rise again', ' as inflation rises', ' more than expected', ', a strong figure', ' and investors should take note'];
export const sentencesOf = (a: Article): { text: string; facts: string[] }[] => [a.title, a.standfirst, ...a.paragraphs.flatMap(p => p.sentences)];
/** The same article with one sentence changed. */
export const withSentence = (a: Article, k: number, text: string, facts?: string[]): Article => { const b = structuredClone(a), s = sentencesOf(b)[k]!; s.text = text; if (facts) s.facts = facts; return b; };

export function mutants(a: Article, sheet: NewsSheet): { kind: 'figure' | 'month' | 'year' | 'pair' | 'added'; text: string; article: Article }[] {
  const out: ReturnType<typeof mutants> = [], figures = [...new Set(sheet.facts.flatMap(f => f.says.match(/\d+(?:,\d{3})*(?:\.\d+)?(?=%| percentage| jobs)/g) ?? []))];
  sentencesOf(a).forEach(({ text }, k) => {
    const put = (kind: (typeof out)[number]['kind'], at: number, old: string, now: string): void => { if (old !== now) { const t = text.slice(0, at) + now + text.slice(at + old.length); out.push({ kind, text: t, article: withSentence(a, k, t) }); } };
    for (const m of text.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?(?=%| percentage| jobs| to 0| more than in)/g)) for (const f of figures) put('figure', m.index, m[0], f);
    for (const m of text.matchAll(new RegExp(`\\b(?:${MONTHS.join('|')})\\b`, 'g'))) for (const f of MONTHS) put('month', m.index, m[0], f);
    for (const m of text.matchAll(/\b20\d\d\b/g)) put('year', m.index, m[0], String(Number(m[0]) - 1));
    for (const [x, y] of PAIRS) for (const [old, now] of [[x, y], [y, x]] as const) for (const m of text.matchAll(new RegExp(`\\b${old}\\b`, 'g'))) put('pair', m.index, old, now);
    const end = text.replace(/\.$/, '');
    for (const add of ADDED) put('added', 0, text, `${end}${add}${end === text ? '' : '.'}`);
  });
  return out;
}
