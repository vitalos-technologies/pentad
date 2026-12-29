// Grading a call or a check against what the price did (docs/34-journal-and-scorecard.md section 3). Pure functions.
// Prices are in units of 1e-9.
import { changeBps } from './discover.ts';
import type { Signal } from './technicals.ts';

export type Action = 'buy' | 'hold' | 'sell';

export interface GradeInput {
  action: Action;
  /** Next session's open after the call, or the average fill price for an executed order. Null until there is one. */
  referencePrice: bigint | null;
  /** Latest close, up to the horizon's. Null until the first session after the call has closed. */
  markPrice: bigint | null;
  /** A move this large counts (2% = 200 for shares, 4% = 400 for coins). */
  bandBps: bigint;
  /** Completed sessions since the call. 0 means the grade is still "Open". */
  sessionsElapsed: number;
  horizonSessions: number;
}
/** `moveBps` and `move` are rounded, for showing; the grade itself is judged on the exact prices. */
export interface Grade { state: 'open' | 'right' | 'wrong'; final: boolean; moveBps: bigint; label: string; move?: string }

export function grade(i: GradeInput): Grade {
  if (!Number.isInteger(i.sessionsElapsed) || i.sessionsElapsed < 0 || !Number.isInteger(i.horizonSessions) || i.horizonSessions < 1 || i.bandBps <= 0n) {
    throw new RangeError('sessions, horizon or band out of range');
  }
  if (i.sessionsElapsed === 0) return { state: 'open', final: false, moveBps: 0n, label: 'Open' };
  const { referencePrice: reference, markPrice: mark } = i;
  const moveBps = changeBps(mark, reference);
  if (mark === null || reference === null || moveBps === null) throw new RangeError('a call with a completed session needs a reference and a close above zero');

  const change = (mark - reference) * 10_000n;
  const band = i.bandBps * reference;
  const up = change >= band;
  const down = change <= -band;
  const right = i.action === 'buy' ? up : i.action === 'sell' ? down : !up && !down;
  const tenths = ((change < 0n ? -change : change) + 5n * reference) / (10n * reference); // of a percent, rounded once
  return {
    state: right ? 'right' : 'wrong', final: i.sessionsElapsed >= i.horizonSessions, moveBps, label: right ? 'Right' : 'Wrong',
    move: `${change < 0n ? 'fell' : 'rose'} ${tenths / 10n}.${tenths % 10n}%`,
  };
}

export interface SessionPrices { open: bigint; close: bigint }

/**
 * Grade from the completed sessions after a call, oldest first, as known at the time of grading. Sessions past the
 * horizon are ignored, so a late grading gives the same final grade as one on the day. `fillPrice` replaces the first
 * open for an executed order, and must be on the same split and dividend basis as the sessions.
 */
export function gradeFromSessions(i: { action: Action; sessions: readonly SessionPrices[]; fillPrice?: bigint | null; bandBps: bigint; horizonSessions: number }): Grade {
  const seen = i.sessions.slice(0, i.horizonSessions);
  return grade({
    action: i.action, bandBps: i.bandBps, horizonSessions: i.horizonSessions, sessionsElapsed: seen.length,
    referencePrice: i.fillPrice ?? seen[0]?.open ?? null, markPrice: seen.at(-1)?.close ?? null,
  });
}

/** A call is opened, and so graded, only when a name's action changes or the name appears for the first time. */
export const opensCall = (previous: Action | null, action: Action): boolean => previous !== action;

/** SCR-011: a check is graded as the call its signal stands for; one with no signal is not graded. */
export const signalAsAction = (signal: Signal): Action | null =>
  signal === '+' ? 'buy' : signal === '-' ? 'sell' : signal === '=' ? 'hold' : null;

export interface HitRate { right: number; total: number; /** "57%", or "Not enough calls yet". */ text: string; /** "24 of 42 calls correct". */ detail: string }

/** Final grades only (SCR-011, SCR-013). */
export function hitRate(grades: readonly Pick<Grade, 'state' | 'final'>[], minimum = 10): HitRate {
  const final = grades.filter(g => g.final);
  const total = final.length;
  const right = final.filter(g => g.state === 'right').length;
  const text = total < minimum || total === 0 ? 'Not enough calls yet' : `${Math.floor((200 * right + total) / (2 * total))}%`;
  return { right, total, text, detail: `${right} of ${total} calls correct` };
}
