// What the Daily run keeps in sight goes by the words of the Worker's sentences (services/worker/src/routes/run.ts). `missing.test.ts` holds each against them.

/** What waits for the Owner's own hand stands in sight whatever else was missing. */
export const ASKS = /reached no phone|no key yet/;
/** Of the others the worst is said without a tap: what kept the run from its work, then what is held, then the decision. The others keep their order. */
export const WORST = [/could not start|broke off|no list of names/i, /hold at Alpaca/, /loss of the day/, /portfolio manager|into proposals/, /researched/];
export const rank = (m: string): number => { const at = WORST.findIndex(w => w.test(m)); return at === -1 ? WORST.length : at; };
