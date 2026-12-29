// Provider text on its way to a sheet (AGT-010, SEC-006): plain text on one line, capped. It stays untrusted data.
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function cleanText(raw: string | null | undefined, max: number): string {
  const text = (raw ?? '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, name: string) => ENTITIES[name]!)
    .normalize('NFKC')
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/[<>]/g, ' ')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\p{C}/gu, '') // zero-width, direction, tag and unassigned characters
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  // Cut between words, and never leave a figure at the end: "$1.24 billion" must not become "$1.24".
  const words = text.slice(0, max).split(' ').slice(0, -1);
  while (words.length && /\p{N}/u.test(words.at(-1)!)) words.pop();
  return `${words.join(' ')}\u2026`;
}
