// Who may be bought, in what order, and what the manager sees (docs/30-engine-spec.md section 5).
import type { Signal } from './technicals.ts';

export interface CandidateRules {
  /** BUY_MIN_PLUSES, BUY_MAX_MINUSES. */
  minPluses: number;
  maxMinuses: number;
  /** MANAGER_SHORTLIST. */
  shortlistSize: number;
}

export interface NameState {
  symbol: string;
  /** 'none' for a dropped or missing verdict, or for Technicals without enough history. A check with no data is '='. */
  signals: { fundamentals: Signal; sentiment: Signal; technicals: Signal };
  /**
   * A check's verdict was carried forward from an earlier day, because the budget ran out or the market was closed. It still
   * counts for a hold or a sell, but never for a new buy. One reused because nothing changed is not carried.
   */
  carried: boolean;
  /** 0 to 10, or null when there is none. */
  fundamentalsScore: number | null;
  /** 0 to 100, or null when there is none. */
  bullishPct: number | null;
  /** Its news is negative without the busiest hours of good news (ENG-040, `hidesAWarning`). */
  warned: boolean;
  /** Last close against the 200-day average, in basis points. */
  aboveBps: bigint | null;
  /** From `roseTooFast`; null when it could not be worked out. */
  roseTooFast: boolean | null;
  /** From `eventStop` or `newsStop`: why the company's own word to the SEC, or a grave headline, keeps it from being bought, or null. */
  eventStop: string | null;
  /** The name's bar is for the run's session. False for every share on a day the US market is closed. */
  priceFresh: boolean;
  tradable: boolean;
  held: boolean;
  hasOpenOrder: boolean;
  pinned: boolean;
}

export interface Candidate {
  symbol: string;
  /** How many of the three signals are '+'. */
  agree: number;
  eligible: boolean;
  /** The first reason that applies, in the order below; null when eligible. */
  ineligibleReason: string | null;
  /** In thousandths of a point, which is exact for the formula. */
  score: number;
}

/** What the Owner reads on a name that the chase guard alone keeps from being bought (ENG-042): every other condition is asked before it. */
export const ROSE_TOO_FAST = 'Rose too fast: waiting';

/**
 * Chase guard (ENG-042): has the close risen more than `limitBps` over the last `sessions` sessions? Null when there are
 * not enough closes to say.
 */
export function roseTooFast(closes: readonly bigint[], limitBps: bigint, sessions: number): boolean | null {
  const last = closes.at(-1);
  const before = closes[closes.length - 1 - sessions];
  if (last === undefined || before === undefined || before <= 0n) return null;
  return (last - before) * 10_000n > limitBps * before;
}

export function assess(n: NameState, r: CandidateRules): Candidate {
  const { fundamentals, sentiment, technicals } = n.signals;
  const all = [fundamentals, sentiment, technicals];
  const pluses = all.filter(s => s === '+').length;
  const minuses = all.filter(s => s === '-').length;

  const ineligibleReason =
    n.held ? 'Already held' :
    n.hasOpenOrder ? 'An order is already open' :
    !n.tradable ? 'Not tradable at the broker' :
    technicals === 'none' ? 'Not enough history' :
    !n.priceFresh ? 'No fresh price' :
    fundamentals === 'none' || sentiment === 'none' ? 'No verdict' :
    n.carried ? 'A check is from an earlier day' :
    minuses > r.maxMinuses || n.warned ? 'A check is negative' :
    pluses < r.minPluses ? 'Too few checks agree' :
    n.eventStop !== null ? n.eventStop :
    n.roseTooFast === true ? ROSE_TOO_FAST :
    n.roseTooFast !== false ? 'Not enough history' :
    null;

  // 100 x (pluses - minuses) + 3 x fundamentals + (bullish share - 50) / 5 + min(above_pct, 25) / 5, times 1,000.
  // A check with nothing to score takes the middle of its range, as its '=' does.
  const above = n.aboveBps === null ? 0n : n.aboveBps < 2500n ? n.aboveBps : 2500n;
  const score = 100_000 * (pluses - minuses) + 3_000 * (n.fundamentalsScore ?? 5) + 200 * ((n.bullishPct ?? 50) - 50) + 2 * Number(above);
  return { symbol: n.symbol, agree: pluses, eligible: ineligibleReason === null, ineligibleReason, score };
}

const bySymbol = (a: { symbol: string }, b: { symbol: string }): number => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0);

/** Higher score first; ties by symbol. */
export const rank = (candidates: readonly Candidate[]): Candidate[] => [...candidates].sort((a, b) => b.score - a.score || bySymbol(a, b));

export interface ShortlistEntry extends Candidate { held: boolean; pinned: boolean }

/** ENG-041: every held name, then every pinned name, then the rest of the top eligible candidates, each by rank. */
export function shortlist(names: readonly NameState[], r: CandidateRules): ShortlistEntry[] {
  const state = new Map(names.map(n => [n.symbol, n]));
  if (state.size !== names.length) throw new RangeError('a symbol appears twice');
  const ranked = rank(names.map(n => assess(n, r))).map(c => ({ ...c, held: state.get(c.symbol)!.held, pinned: state.get(c.symbol)!.pinned }));
  const top = new Set(ranked.filter(c => c.eligible).slice(0, r.shortlistSize).map(c => c.symbol));
  const group = (c: ShortlistEntry): number => (c.held ? 0 : c.pinned ? 1 : 2);
  return ranked.filter(c => c.held || c.pinned || top.has(c.symbol)).sort((a, b) => group(a) - group(b));
}
