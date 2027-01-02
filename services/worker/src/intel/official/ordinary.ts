// Which words of a title are ordinary ones, and which may be somebody's name (INT-085). The list is config/title-words.json, and what isn't in it counts as a name. Pure; the list is laid out when it is first asked for.
import list from '../../../../../config/title-words.json' with { type: 'json' };

interface Lists { words: ReadonlySet<string>; names: ReadonlySet<string>; places: ReadonlySet<string>; people: ReadonlySet<string>; surnames: ReadonlySet<string>; firsts: ReadonlySet<string> }
let laid: Lists | null = null;
const lists = (): Lists => { const set = (s: string): Set<string> => new Set(s.split(' ')); return (laid ??= { words: set(list.words), names: set(list.names), places: set(list.places), people: set(list.people), surnames: set(list.surnames), firsts: set(list.firsts) }); };

/** What stands before a word that is known without it. */
const AHEAD = /^(?:anti|non|multi|micro|cyber|crypto|inter|intra|trans|sub|super|under|over|pre|post|re|un|mis|dis|de|co|bio|geo|tele|counter|mid|semi|off|on|out|up)(?=\p{L}{4})/u;
const ENDS: readonly (readonly [string, readonly string[]])[] = [['s', ['']], ['es', ['']], ['ies', ['y']], ['ed', ['', 'e']], ['ied', ['y']], ['ing', ['', 'e']], ['ly', ['']], ['ness', ['']], ['ability', ['able']], ['ization', ['ize', 'al']], ['isation', ['ise']]];
/** The words of the list that it can be a form of. */
function formsOf(w: string): string[] {
  const of = ENDS.flatMap(([end, but]) => (w.endsWith(end) && (end !== 'es' || /(?:s|x|z|ch|sh|o)es$/.test(w)) && w.length - end.length >= 3 ? but.map(b => w.slice(0, -end.length) + b) : [])), twice = /(\p{L})\1(?:ed|ing)$/u.exec(w), ahead = AHEAD.exec(w);
  return [...of, ...(twice ? [w.slice(0, twice.index + 1)] : []), ...(ahead ? [w.slice(ahead[0].length)] : [])];
}
/** What was looked up before, for as long as it stays small. */
let seen = new Map<string, boolean>();
function ordinary(w: string): boolean {
  const before = seen.get(w);
  if (before !== undefined) return before;
  const { words, names, places } = lists(), is = !names.has(w) && (words.has(w) || places.has(w) || formsOf(w).some(f => words.has(f)));
  if (seen.size > 20_000) seen = new Map();
  seen.set(w, is);
  return is;
}
const one = (w: string): string => w.replace(/(?<=m)en$/, 'an').replace(/ies$/, 'y').replace(/(?<=[^s])s$/, '');
const aPerson = (w: string): boolean => lists().people.has(w) || lists().people.has(one(w));

/** `gap`: what stands between it and the word before. `known`: it is no name for sure, unless `surname` or `first` says that it is one as well. `person`: a word for somebody. `initials`: "Q." or "JP". */
export interface Word { text: string; small: string; at: number; gap: string; capital: boolean; known: boolean; person: boolean; surname: boolean; first: boolean; initials: boolean; place: boolean }
const WORD = /(?:\p{Lu}\.){2,}|[\p{L}\p{N}](?:[\p{L}\p{N}&+]|[.'\u2019-](?=[\p{L}\p{N}]))*/gu;
const DOTTED = /^(?:U\.S|U\.K|E\.U|U\.N|D\.C|N\.V|S\.A|B\.V|A\.G|L\.P)\.?(?:[A-Z]\.)*$/, TWO = /^(?:EU|US|UK|UN|AI|IT|TV|UV|II|IV|VI|IP|PC|HR|NY|DC|EV|HQ|ID|NV|SA|BV|AG|LP|SE|AB|BT|3D)$/;
/** "MiFIR", "TrialBlazer": nobody is written like that, but for "McExample" and the like. */
const BRAND = /^(?!(?:Mc|Mac|De|Del|Da|Di|Du|La|Le|Lo|Van|Von|Fitz|St)\p{Lu}).*\p{Ll}\p{Lu}/u;
export function wordsIn(text: string): Word[] {
  const quiet = !/\p{Lu}/u.test(text), loud = (text.match(/\p{Lu}/gu) ?? []).length > 4 * (text.match(/\p{Ll}/gu) ?? []).length; // all in capitals, or none at all: then every word may be a name
  let end = 0;
  return [...text.matchAll(WORD)].map(m => {
    const raw = m[0].replace(/['\u2019]s$/i, ''), small = raw.normalize('NFKC').toLowerCase().replace(/\u2019/g, '\''), parts = small.split('-').filter(Boolean), gap = text.slice(end, m.index), after = text[m.index + m[0].length];
    end = m.index + m[0].length;
    const initials = (/^\p{Lu}$/u.test(raw) && after === '.') || (/^(?:\p{Lu}\.){2,}$/u.test(raw) && !DOTTED.test(raw)) || (!loud && /^[A-Z]{2}$/.test(raw) && !TWO.test(raw) && !aPerson(small));
    const sign = /\p{N}/u.test(raw) || /^(?:\p{Lu}\.){2,}$/u.test(raw) || raw.length === 1 || (!loud && (/^[A-Z][A-Z&]{1,3}(?:-[A-Z]{2,4})*s?$/.test(raw) || BRAND.test(raw)));
    return {
      text: raw, small, at: m.index, gap, capital: quiet || /^\p{Lu}/u.test(raw), initials, known: !initials && (sign || parts.every(p => ordinary(p) || p.length === 1 || (aPerson(p) && !lists().names.has(p)))), person: parts.some(aPerson),
      surname: lists().surnames.has(small), first: lists().firsts.has(small), place: lists().places.has(small),
    };
  });
}
