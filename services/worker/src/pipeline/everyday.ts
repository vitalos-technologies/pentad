// What the news brake knows of the names everybody uses (config/entities.json), and nothing else of that file. The brake and the settings'
// fingerprint (run/trial-settings.ts) both take it from here, so a field that decides can't be missing in the fingerprint. Loads nothing:
// the gate's script runs it with plain Node.

/** One entry of config/entities.json. `added`: the day it came to the file, for a name that wasn't there on 1 January 2027. */
export interface Entity { symbol: string; tickers: readonly string[]; name: string; names: readonly string[]; unclear: readonly string[]; legal: readonly string[]; strict: boolean; never: readonly string[]; added?: string }
export interface Everyday { tickers: string[]; words: string[]; /** A word as well: it counts as it is written, and not where `never` fits. */ strict: boolean; never: string[] }

export const everydayOf = (e: Entity): Everyday => ({ tickers: [...new Set([e.symbol, ...e.tickers])], words: [e.name, ...e.names, ...e.unclear, ...e.legal], strict: e.strict, never: e.strict ? [...e.never] : [] });
