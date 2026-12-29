// Provider text on its way to a sheet (AGT-010, SEC-006): plain text on one line, capped. It stays untrusted data.
// `plain` has cleaned stored text once already; it is run again here, because this is the last stop before the model.
import { plain } from '../providers/check.ts';

export function cleanText(raw: string | null | undefined, max: number): string {
  // An entity can turn into a tag or an unseen character, so those are taken out after it as well.
  const shown = (raw ?? '').slice(0, 5000).replace(/<(script|style)\b[^]*?(?:<\/\1\s*>|$)/gi, ' ');
  const text = plain(plain(shown).normalize('NFKC')).replace(/[<>]/g, ' ').replace(/[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').replace(/\s+/g, ' ').trim();
  const cutBefore = /(?:\u2026|\.\.\.)$/.test(text);
  if (text.length <= max && !cutBefore) return text;
  // Cut between words, and never leave a figure at the end: "$1.24 billion" must not become "$1.24".
  const words = (text.length <= max ? text.replace(/[\s\u2026.]+$/, '') : text.slice(0, max)).split(' ');
  if (text.length > max) words.pop();
  while (words.length && /\p{N}/u.test(words.at(-1)!)) words.pop();
  return `${words.join(' ')}\u2026`;
}
