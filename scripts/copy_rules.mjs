// Finds banned words the way a reader would see them, however they are typed or broken over lines.

/** Curly quotes, special hyphens and spaces, escapes and HTML entities as the plain characters they look like. Lines stay lines. */
export const plain = text => text
  .replace(/\\u\{?([0-9a-f]{4,6})\}?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d{1,6});/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&(?:rsquo|lsquo|apos);/g, "'").replace(/&nbsp;/g, ' ').replace(/&shy;/g, '')
  .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
  .replace(/[\u2018\u2019\u201b\u02bc\u00b4\u2032]/g, "'")
  .replace(/[\u2010-\u2015\u2212\ufe63\uff0d]/g, '-')
  .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ');

// Between two words: spaces, a line break with its comment or quote mark, a tag, or one string joined to the next.
const GAP = String.raw`(?:\s|\\n|<[^<>]*>|(?<=\n[ \t]*)(?:\*|//|>|\|)|['"` + '`' + String.raw`]\s*\+\s*['"` + '`' + String.raw`])`;
const pattern = phrase => phrase.split(' ').map(w => w.split('-').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(`-${GAP}*`)).join(`${GAP}+`);

/** Every banned word in `text`, with its line. `text` is already plain; an allowed phrase is left out first. */
export function bannedIn(text, banned, allowed) {
  let left = text;
  for (const a of allowed) left = left.replace(new RegExp(pattern(plain(a)), 'g'), m => m.replace(/[^\n]/g, ' '));
  return banned.flatMap(word => [...left.matchAll(new RegExp(`(?<![A-Za-z])${pattern(plain(word))}(?![A-Za-z])`, 'gi'))]
    .map(m => ({ word, line: left.slice(0, m.index).split('\n').length })));
}
