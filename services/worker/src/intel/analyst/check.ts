// From the analyst's choice to the report (docs/36-intelligence.md section 5, ADR-044): an id or a pair that isn't allowed is dropped and counted, never put
// right, and every sentence is the one that code wrote of that item beforehand. What speaks against the picture, what is open and what is missing stands
// there whatever was chosen, and before what was. Pure, like the sheet.
import { parseAnswer, type Validated } from '../../agents/validate.ts';
import { Choice, LISTS, type Kind, type ListName } from './answer.ts';
import type { Built, Entry, Ref } from './sheet.ts';

export interface Statement { kind: Kind; text: string; items: Ref[] }
export type Why = 'an id that is not on the sheet' | 'not for this part' | 'chosen twice' | 'too many in one part' | 'nothing that it touches';
export interface Report { lists: Record<ListName, Statement[]>; kept: number; dropped: { list: ListName; why: Why }[] }

/** What is chosen for one part, and what code puts there itself at most. */
const MOST = 3, PLACED = 6;

export function composed(choice: Choice, { entries }: Built, byId: ReadonlyMap<string, Entry>): Report {
  const out: Report = { lists: Object.fromEntries(LISTS.map(l => [l, [] as Statement[]])) as Report['lists'], kept: 0, dropped: [] };
  const say = (list: ListName, e: Entry, text = e.lines[list]!, kind = e.kind): void => { if (out.lists[list].some(s => s.text === text)) return; out.lists[list].push({ kind, text, items: e.refs }); out.kept++; };
  for (const list of LISTS) for (const e of entries.filter(e => e.always.includes(list)).sort((a, b) => b.weight - a.weight).slice(0, PLACED)) say(list, e);
  for (const list of LISTS) {
    const chosen = list === 'matters' ? choice.matters : ((choice as Record<string, unknown>)[list] as string[] | undefined ?? []).map(item => ({ item, touches: null })), seen = new Set<string>();
    for (const { item, touches } of chosen) {
      const e = byId.get(item), why: Why | null = !e ? 'an id that is not on the sheet' : !e.item!.lists.includes(list) ? 'not for this part' : seen.has(item) ? 'chosen twice' : seen.size >= MOST ? 'too many in one part' : touches !== null && !e.item!.touches!.includes(touches) ? 'nothing that it touches' : null;
      if (why) { out.dropped.push({ list, why }); continue; }
      seen.add(item);
      if (touches === null) say(list, e!); else say(list, e!, e!.touch!(touches), e!.kind === 'fact' ? 'reading' : e!.kind);
    }
  }
  // An empty part would say that there is nothing: what speaks against it, and the summary, are never empty while there is something to say.
  for (const list of ['summary', 'bear'] as const) { const first = entries.filter(e => e.lines[list] !== undefined).sort((a, b) => b.weight - a.weight)[0]; if (!out.lists[list].length && first) say(list, first); }
  return out;
}

/** The whole answer. `tell` hears what came of it. */
export function checkChoice(raw: string, built: Built, byId: ReadonlyMap<string, Entry>, tell: (r: Report) => void = () => undefined): Validated<Report> {
  const got = parseAnswer(raw, Choice);
  if (!got.ok) return got;
  const report = composed(got.answer, built, byId);
  tell(report);
  return { ok: true, answer: report };
}
