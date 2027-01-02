// What the matcher, the event rules and the story keys share: a headline made plain, and phrases found in it by their first word.
const ENTITY: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: '-', mdash: '-', hellip: '...', eacute: 'é', pound: '£', euro: '€' };

/** HTML entities, curly quotes, long dashes and runs of spaces as plain characters. */
export function plain(title: string): string {
  let t = title;
  for (let i = 0; i < 2 && t.includes('&'); i++) {
    t = t.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (all, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
      if (name !== undefined) return ENTITY[name.toLowerCase()] ?? all;
      const code = hex === undefined ? Number(dec) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    });
  }
  return t.replace(/[\u2018\u2019\u201B\u02BC`\u00B4]/g, "'").replace(/[\u201C\u201D\u201E]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\s\u00A0\u200B\u00AD]+/g, ' ').trim();
}

const letters = (s: string): string => s.toLowerCase().replace(/^the /, '').replace(/[^\p{L}\p{N}]/gu, '');

/** Without the outlet's own name at the end or the start. With no `site`, a short last part after a bar or a dash goes. */
export function withoutOutlet(title: string, site?: string): string {
  let t = title;
  const home = site === undefined ? '' : letters(site.replace(/^(?:www|news|en|english|edition|uk|us)\./, '').split('.')[0] ?? '');
  for (let i = 0; i < 3; i++) {
    const cut = /^(.*\S) ?(\||»|::| - | : )\s*([^|»]{1,60})$/.exec(t);
    const [, head, bar, tail] = cut ?? [];
    if (head === undefined || bar === undefined || tail === undefined || head.length < 18) break;
    const end = letters(tail);
    const own = home.length > 2 && end.length > 2 && (home.includes(end) || end.includes(home));
    const short = tail.split(' ').length <= 5;
    if (own || bar === '|' || bar === '»' || bar === '::' || (site === undefined && bar === ' - ' && short)) t = head.trim(); else break;
  }
  return t;
}

const WORD = /[\p{L}\p{N}]+/gu;
const inWord = /[\p{L}\p{N}]/u;
const flat = (s: string): string => s.toLowerCase().replace(/-/g, ' ');

/** A headline ready to be searched: `low` has the same length as `text`, so places in one are places in the other. */
export interface Line { text: string; low: string; words: { at: number; word: string }[] }
export function lineOf(text: string): Line {
  const same = flat(text);
  const low = same.length === text.length ? same : Array.from(text, c => { const l = flat(c); return l.length === c.length ? l : c; }).join('');
  return { text, low, words: [...low.matchAll(WORD)].map(m => ({ at: m.index, word: m[0] })) };
}

/** `cased`: how far capitals count. 'all': each capital of the phrase must be one in the text; 'first': only the first letter. */
export interface Phrase<T> { text: string; low: string; cased: 'all' | 'first'; of: T }
export type Phrases<T> = Map<string, Phrase<T>[]>;
export function addPhrase<T>(to: Phrases<T>, text: string, of: T, cased: Phrase<T>['cased'] = 'all'): void {
  const low = flat(text);
  const first = /[\p{L}\p{N}]+/u.exec(low)?.[0];
  if (first === undefined) return;
  const list = to.get(first) ?? [];
  list.push({ text, low, cased, of });
  to.set(first, list);
}

const isCapital = (c: string): boolean => c !== c.toLowerCase();
function fits<T>(line: Line, at: number, p: Phrase<T>): boolean {
  if (!line.low.startsWith(p.low, at)) return false;
  const after = line.low[at + p.low.length];
  if (after !== undefined && inWord.test(after) && inWord.test(p.low.at(-1)!)) return false;
  for (let i = 0; i < p.text.length; i++) {
    if (isCapital(p.text[i]!) && !isCapital(line.text[at + i]!)) return false;
    if (p.cased === 'first') return true;
  }
  return true;
}

export interface Found<T> { at: number; end: number; phrase: Phrase<T> }
export function findAll<T>(line: Line, phrases: Phrases<T>): Found<T>[] {
  const found: Found<T>[] = [];
  for (const { at, word } of line.words) {
    for (const phrase of phrases.get(word) ?? []) {
      const lead = phrase.low.indexOf(word); // a phrase may begin with a sign: "$AAPL", "+3%"
      const from = at - lead;
      if (from >= 0 && fits(line, from, phrase)) found.push({ at: from, end: from + phrase.low.length, phrase });
    }
  }
  return found;
}
