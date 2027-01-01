import type { ReactNode } from 'react';
import type { ScoreRange } from '@pentad/shared/schemas';
import { oneOf, useKept } from '../router.tsx';

const RANGES: readonly (readonly [ScoreRange, string])[] = [['30', '30 days'], ['90', '90 days'], ['all', 'All']];
/** The time that Scorecard and the screens behind it look at: the choice, and the buttons for it. */
export function useRange(): [ScoreRange, ReactNode] {
  const [range, show] = useKept<ScoreRange>('range', 'all', oneOf(RANGES.map(([r]) => r)));
  return [range, <div key="range" className="seg3" role="group" aria-label="Range">{RANGES.map(([r, name]) => <button key={r} type="button" aria-pressed={r === range} onClick={() => show(r)}>{name}</button>)}</div>];
}
