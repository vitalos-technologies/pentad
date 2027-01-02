// Which stocks of Pentad's list an office names, and whether a name is that of a firm (INT-084, INT-085). An office writes in sentences and advertises nothing, so more is sure here than in a headline of the news. Pure but for the list itself.
import entities from '../../../../../config/entities.json';
import { matcher } from '../matcher.ts';

/** `in`: those a title is about, with the office's own sentences under it. `firm`: whether these words are the name of a firm of the list, and not of a person. */
export interface Stocks { in: (title: string, lines: readonly string[]) => string[]; firm: (name: string) => boolean; /** Whether it names somebody who leads a firm of the list. */ person: (text: string) => boolean }
export const NO_STOCKS: Stocks = { in: () => [], firm: () => false, person: () => false };

const STOCKS = entities.names.filter(e => e.kind === 'stock');
const esc = (w: string): string => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** In the list some people stand among the words for their firm. */
const AMONG_THE_WORDS = ['Warren Buffett', 'Buffett', 'Michael Saylor', 'Saylor', 'Mary Barra', 'Justin Sun'];
const people = new Set([...entities.names.flatMap(e => e.people), ...AMONG_THE_WORDS]);
const PEOPLE = new RegExp(`(?<![\\p{L}-])(?:${[...people].map(esc).join('|')})(?![\\p{L}-])`, 'u');
const FIRMS = new Set(STOCKS.flatMap(e => [...e.legal, ...e.names, ...e.unclear, ...e.former, ...e.subsidiaries]).filter(n => !people.has(n)));
/** "Apple", "Visa", "Target": a word as well. In a title any word can have a capital, so it is the company where the office's own sentence writes it as a name, and not at its beginning or as a part of a longer name. */
const DOUBTFUL = STOCKS.flatMap(e => e.unclear.filter(w => !people.has(w)).map(w => ({
  symbol: e.symbol, title: new RegExp(`(?<!\\b(?:Former|former|Ex|ex)[ -])(?<![\\p{L}\\p{N}-])${esc(w)}(?![\\p{L}\\p{N}-])`, 'u'),
  line: new RegExp(`[\\p{L}\\p{N},;] \\(?${esc(w)}(?![\\p{L}\\p{N}-])(?! (?!(?:Inc|Corp|Corporation|Co|Company|Ltd|Limited|plc|PLC|LLC|Platforms|Group|Holdings)\\b)\\p{Lu})`, 'u'),
})));
/** What the engine's rules for the news set aside, and an office means. */
const MEANT: ReadonlySet<string> = new Set(['an advert', 'one of a list of names']);

/** `misfits`: symbols that have passed to another firm than the one described. */
export const stocksOf = (misfits: ReadonlySet<string>): Stocks => ({
  in: (title, lines) => [...new Set([
    ...matcher.match({ title, url: '', site: '', organisations: [], themes: [] }, misfits).filter(m => m.state === 'counts' || MEANT.has(m.why)).map(m => m.symbol),
    ...DOUBTFUL.filter(d => !misfits.has(d.symbol) && d.title.test(title) && lines.some(l => d.line.test(l))).map(d => d.symbol),
  ])],
  firm: name => FIRMS.has(name),
  person: text => PEOPLE.test(text),
});
