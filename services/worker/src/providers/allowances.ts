// What each provider may be asked in a day (DAT-004). config/providers.json holds the daily run's, and which providers stand there is part of the
// trial's rules; the ones that only the Intelligence Engine asks stand in config/intelligence.json, so that adding one changes no rule
// (ADR-037). The outlets' feeds, which only the news page asks, stand there too (ADR-040).
import { providers as engine } from '../../../../config/intelligence.json';
import daily from '../../../../config/providers.json';
import type { Allowance } from './budget.ts';
import type { Provider } from './endpoints.ts';

export const allowances: Record<Provider, Allowance> = { alpaca: daily.alpaca, finnhub: daily.finnhub, sec: daily.sec, fred: daily.fred, coingecko: daily.coingecko, ...engine };
/** Asked by the engine or the news page alone: no reason for a word about a run, and no part of the trial's report. */
export const ENGINE_ONLY: ReadonlySet<string> = new Set(Object.keys(engine));
