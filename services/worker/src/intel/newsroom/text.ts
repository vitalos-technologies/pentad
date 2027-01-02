// Text as it is read by every check of the newsroom, and the list of words that none may hold. Pure.
/** One kind of space, dash and quotation mark. */
export const readable = (text: string): string => text.replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, '...').trim();

/** scripts/banned_words.yaml */
export interface Banned { banned: readonly string[]; allowed: readonly string[] }
export function bannedFrom(yaml: string): Banned {
  const under = (key: string): string[] => [...(new RegExp(`^${key}:\\n((?:[ \\t]+.*\\n|\\n)*)`, 'm').exec(`${yaml}\n`)?.[1] ?? '').matchAll(/^\s*- "(.*)"\s*$/gm)].map(m => m[1]!);
  const got = { banned: under('banned'), allowed: under('allowed_phrases') };
  if (!got.banned.length) throw new Error('the list of banned words could not be read');
  return got;
}
