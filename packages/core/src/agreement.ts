// "3 of 3 agree" on Asset detail (APP-110): how many of the checks that have a verdict point the way the call does.
import type { Action } from './grading.ts';
import type { Signal } from './technicals.ts';

const WAY: Record<Action, Signal> = { buy: '+', hold: '=', sell: '-' };

/** Without a call there is nothing to agree with. A check without a verdict is not counted. */
export function agreement(call: Action | null, signals: readonly Signal[]): { count: number; of: number } {
  const said = call === null ? [] : signals.filter(s => s !== 'none');
  return { count: said.filter(s => s === WAY[call!]).length, of: said.length };
}
