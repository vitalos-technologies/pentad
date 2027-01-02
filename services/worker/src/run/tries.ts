// What failed at first and was got whole by a later try. Its rows stay in the journal as they were written (`ok` = 0): this says of them,
// for whoever reads them, that nothing was missing in the end. The run itself judges by the same rule (./daily.ts).

/** How the note of a price step begins when a price moved too far to be believed. No later answer makes that good. */
export const MOVED = 'moved by more than a quarter in a day and no listed split explains it, so no price tonight';
/** And how a price step says that a name still has none. */
export const NO_BAR = 'no bar for';
/** The step that looks, name by name, whether the day's own price is stored when all the asking is over. */
export const PRICE_CHECK = 'price check';
/** How its note begins, before the names. The Owner reads it. */
export const NO_PRICE = 'no price of the day';
/** Or, when there is one that only stands in until the consolidated feed has its own: a small part of the day's trades. */
export const ONE_EXCHANGE = 'a price from one exchange only';

interface Row { step: string; ok: number; note: string | null }
const tryOf = (step: string): number | null => { const k = /^prices (\d+)(?:: dropped)?$/.exec(step)?.[1]; return k === undefined ? null : Number(k); };
const ORDER = ['first', 'second', 'third', 'fourth', 'fifth'];
const nth = (k: number): string => ORDER[k - 1] ?? `${k}th`;

/** Whether every price was of that day, for the Daily run; one from a single exchange is. Told by the look at the end, and in a run without one by the steps that ask for prices. */
export function allNew(rows: readonly Row[]): boolean {
  const looked = rows.find(r => r.step === PRICE_CHECK), cured = madeGood(rows).rows;
  return looked ? looked.ok === 1 || looked.note?.startsWith(ONE_EXCHANGE) === true : !rows.some(r => !r.ok && !cured.has(r) && /^(calendar|coin days|(coin )?prices)\b/.test(r.step));
}

/**
 * The failed rows of a run that a later try made good, and one sentence for it. Every try asks for all the shares again, and a further one
 * comes only while a price is missing: so when the last one was whole, nothing is missing. One bad move keeps all of them as they are, and
 * so does a run that broke off while it was still waiting.
 */
export function madeGood<T extends Row>(rows: readonly T[]): { rows: ReadonlySet<T>; says: string | null } {
  const tries = rows.filter(r => tryOf(r.step) !== null), last = Math.max(0, ...tries.map(r => tryOf(r.step)!)), failed = tries.filter(r => !r.ok);
  // The look by name has the last word: with one missing, nothing was made good.
  const open = rows.some(r => r.step === PRICE_CHECK && !r.ok) || tries.some(r => tryOf(r.step) === last && (!r.ok || r.note?.includes(NO_BAR)));
  if (!failed.length || open || failed.some(r => r.note?.startsWith(MOVED))) return { rows: new Set(), says: null };
  const which = [...new Set(failed.map(r => tryOf(r.step)!))].sort((a, b) => a - b).map(nth);
  return { rows: new Set(failed), says: `The ${which.join(' and ')} ${which.length === 1 ? 'try' : 'tries'} for prices failed, the ${nth(last)} got them all.` };
}
