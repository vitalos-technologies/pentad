// Which of the things there are to write about are written about (INT-074). Significance decides, and nothing else: what is held, pinned or proposed is not among what this can see. Pure.
import type { Candidate } from './economy.ts';
import type { Kind } from './facts.ts';

/** One that was written or dropped. Neither is tried again. */
export interface Tried { id: string; kind: Kind; subject: string; day: string; written: boolean }
/** Kinds of which there is one a day at most, whatever it is about. */
const ONCE: readonly Kind[] = ['ahead', 'briefing', 'week'];

/** What others said. One page of theirs is written about once, and all of them together only so often a day that the economy's own figures still find room. */
const THEIRS: readonly Kind[] = ['notice', 'press'];

export function choose(candidates: readonly Candidate[], tried: readonly Tried[], today: string, most: number, mostOfTheirs: number): Candidate[] {
  const ids = new Set(tried.map(t => t.id)), isToday = (t: Tried): boolean => t.day === today, left = Math.max(0, most - tried.filter(t => t.written && isToday(t)).length);
  let theirs = Math.max(0, mostOfTheirs - tried.filter(t => THEIRS.includes(t.kind) && isToday(t)).length); // a dropped one has cost as much
  return candidates.filter(c => !ids.has(c.sheet.id) && !(ONCE.includes(c.kind) && tried.some(t => t.kind === c.kind && t.day === c.day)) && !(THEIRS.includes(c.kind) && tried.some(t => t.kind === c.kind && t.subject === c.subject)))
    .sort((a, b) => b.significance - a.significance || (a.sheet.id < b.sheet.id ? -1 : 1)).filter(c => !THEIRS.includes(c.kind) || theirs-- > 0).slice(0, left);
}
