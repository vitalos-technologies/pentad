// Does the pool still mean the company we describe? The names in config/entities.json were written by hand; the pool's own names come from the broker.
// A symbol that has gone to another company, or that we described wrongly, must not collect stories (docs/36-intelligence.md section 3).
import type { Entities, Entity } from './match.ts';

export interface Misfit { symbol: string; /** The pool's name for it. */ name: string; /** Ours; null when the symbol isn't described at all. */ ours: string | null }

/** What says the kind of paper or firm, not whose it is. */
const PAPER = /\/ us dollar|\b(?:american depositary (?:shares?|receipts?)|(?:new york|ny) registry|(?:subordinate|limited) voting|capital stock|each re(?:presenting|presents|pstg|p)\b.*)/g;
const KIND = new Set('inc incorporated corp corporation co company companies cos plc ltd limited llc lp sa se nv ag ab as asa spa sab de cv the and group holding holdings class cl common ordinary registered stock share shares sponsored unsponsored adr ads adrs series com'.split(' '));
/** "Alpha Example, Inc. Class A Common Stock" and "The Alpha Example Company" are both "alpha example". */
export function coreOf(name: string): string {
  const words = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(PAPER, ' ').replace(/\.com\b/g, ' ').replace(/(?<=\b\p{L})[./](?=\p{L}\b)/gu, '').replace(/['’.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = words.filter((w, i) => !KIND.has(w) && !(i > 0 && /^[a-c]$/.test(w)));
  return (kept.length > 0 ? kept : words).join(' ');
}

function fits(name: string, e: Entity): boolean {
  const core = coreOf(name);
  if ([e.name, ...e.legal, ...e.names, ...e.former].some(n => coreOf(n) === core)) return true;
  // One name may be the beginning of the other ("JPMorgan", "JPMorgan Chase"), but not with a word that others use too: Target is not Target Hospitality.
  const starts = (long: string, short: string): boolean => long.startsWith(`${short} `);
  const common = new Set(e.unclear.map(coreOf));
  return [e.name, ...e.legal, ...e.names, ...e.former].map(coreOf).some(ours => !common.has(ours) && !common.has(core) && (starts(core, ours) || starts(ours, core)));
}

/** The members of the pool whose name isn't one of ours for that symbol. The engine asks once a day, shows how many, and gives their symbols to matchRow. */
export function checkNames(members: readonly { symbol: string; name: string }[], entities: Entities): Misfit[] {
  const known = new Map(entities.names.map(n => [n.symbol, n]));
  return members.flatMap(({ symbol, name }) => {
    const e = known.get(symbol);
    return e !== undefined && fits(name, e) ? [] : [{ symbol, name, ours: e?.name ?? null }];
  });
}
