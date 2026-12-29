// Grading a call against what the price did (docs/34-journal-and-scorecard.md section 3). Pure function.

export type Action = 'buy' | 'hold' | 'sell';
export interface GradeInput {
  action: Action;
  /** Next session's open after the call, or the average fill price for an executed order. Micro-dollars. */
  referenceMicros: bigint;
  /** Latest close. Micro-dollars. */
  markMicros: bigint;
  /** A move this large counts (2% = 200 for shares, 4% = 400 for coins). */
  bandBps: bigint;
  /** Completed sessions since the call. 0 means the grade is still "Open". */
  sessionsElapsed: number;
  horizonSessions: number;
}
export interface Grade { state: 'open' | 'right' | 'wrong'; final: boolean; moveBps: bigint; label: string; move?: string }

export function grade(i: GradeInput): Grade {
  const diff = (i.markMicros - i.referenceMicros) * 10_000n;
  // round half away from zero to the nearest basis point
  const half = i.referenceMicros / 2n;
  const moveBps = diff >= 0n ? (diff + half) / i.referenceMicros : -((-diff + half) / i.referenceMicros);
  if (i.sessionsElapsed < 1) return { state: 'open', final: false, moveBps: 0n, label: 'Open' };
  const right =
    i.action === 'buy' ? moveBps >= i.bandBps :
    i.action === 'sell' ? moveBps <= -i.bandBps :
    moveBps > -i.bandBps && moveBps < i.bandBps;
  const abs = moveBps < 0n ? -moveBps : moveBps;
  const tenths = (abs + 5n) / 10n; // basis points -> tenths of a percent
  const move = `${moveBps < 0n ? 'fell' : 'rose'} ${tenths / 10n}.${tenths % 10n}%`;
  return { state: right ? 'right' : 'wrong', final: i.sessionsElapsed >= i.horizonSessions, moveBps, label: right ? 'Right' : 'Wrong', move };
}
