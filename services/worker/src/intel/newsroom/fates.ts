// What became of an official record in the newsroom (INT-086): an article, or why there is none. Told out of the closed lists of answer.ts and check.ts; what a refused draft said is never told. Pure.
import { DOUBTS, STANDARDS } from './answer.ts';
import type { Fate } from './store.ts';

const LAYERS: Record<string, string> = { code: 'Our code', 'code again': 'Our code', 'fact editor': 'The fact editor', 'standards editor': 'The standards editor', 'chief editor': 'The chief editor' };
export const layerOf = (f: Pick<Fate, 'layer'>): string => LAYERS[f.layer ?? ''] ?? LAYERS.code!;
/** Why there is no article, out of the closed lists of answer.ts and check.ts. What the refused draft said is never told. */
export function refusedAs(f: Fate): string {
  const who = layerOf(f), { word } = f;
  if (f.layer === 'standards editor' && STANDARDS.some(s => s === word)) return `No article. ${who} said no to \u201c${word!}\u201d.`;
  return `No article. ${who}: ${f.layer === 'fact editor' && DOUBTS.some(d => d === word) ? word! : f.why ?? 'refused'}.`;
}
