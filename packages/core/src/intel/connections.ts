// Names that hang together, and what happened to the others (docs/36-intelligence.md section 4). Nobody said that it touches this name:
// each line is inferred, and says no more than what happened and how the two are linked.
import { ukDay } from '../format.ts';
import { wordsOf } from './rows.ts';
import type { Happening } from './readings.ts';

export type How = 'competitor' | 'supplier' | 'customer' | 'same_sector';
export interface Link { symbol: string; how: How }
export interface Connected extends Link { line: string | null }
const HOW: Readonly<Record<How, string>> = { competitor: 'a competitor', supplier: 'a supplier', customer: 'a customer', same_sector: 'the same sector' };
const ORDER: readonly How[] = ['supplier', 'customer', 'competitor', 'same_sector'];
/** From this weight on, or told by three sites and more, something is worth a line at another name. */
const WEIGHT = 2;

/** Written links first, then those of the sector with news. `line` is null where nothing of weight happened. */
export function connectedOf(symbol: string, links: readonly Link[], happened: ReadonlyMap<string, readonly Happening[]>, asOf: string, most = 8): Connected[] {
  const seen = new Set([symbol]), out: Connected[] = [];
  for (const l of [...links].sort((a, b) => ORDER.indexOf(a.how) - ORDER.indexOf(b.how))) {
    if (seen.has(l.symbol)) continue;
    seen.add(l.symbol);
    const h = happened.get(l.symbol)?.find(x => x.weight >= WEIGHT || x.sites >= 5);
    if (h || l.how !== 'same_sector') out.push({ ...l, line: h ? `${wordsOf(h.type)} at ${l.symbol}, ${HOW[l.how]}, ${ukDay(h.at, asOf)}. What it means here is inferred` : null });
  }
  return out.slice(0, most);
}
