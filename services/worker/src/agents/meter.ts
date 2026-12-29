// The AI budgeter (AGT-006, OPS-040). Money is whole micro-dollars. Before a call it sets aside the most the call could
// cost; a call that could pass the cap is not made. After it, the API's own usage figures replace the guess.

import type { Ledger } from './ledger.ts';

export interface Price { input_per_mtok: number; output_per_mtok: number }
/** config/ai-prices.json. */
export interface Prices { models: Record<string, Price> }

export interface Tokens { in: number; out: number }
export interface Reservation { id: string; model: string; micro: number }

/** config/ai-prices.json holds prices for prompts of 100,000 tokens or fewer. A token is at least one byte, so this is inside it. */
export const MAX_PROMPT_BYTES = 100_000;
/** What the API adds of its own to explain the answer's format. Generous. */
const OVERHEAD_TOKENS = 1_000;

/** Dollars a million tokens are micro-dollars a token. Rounded up, and worked out in thousandths so 0.1 stays exact. */
function cost(price: Price, t: Tokens): number {
  return Math.ceil((t.in * Math.round(price.input_per_mtok * 1000) + t.out * Math.round(price.output_per_mtok * 1000)) / 1000);
}

/** A usable token count. */
export const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export class Meter {
  readonly #cap: number;
  readonly #ledger: Ledger;
  readonly #prices: Prices;

  /** `capUsd` is AI_DAILY_BUDGET_USD. The ledger is the day's, shared by every step and run of it. */
  constructor(capUsd: number, ledger: Ledger, prices: Prices) {
    if (!Number.isFinite(capUsd) || capUsd < 0) throw new RangeError('AI_DAILY_BUDGET_USD must be zero or more');
    this.#cap = Math.floor(capUsd * 1_000_000);
    this.#ledger = ledger;
    this.#prices = prices;
  }

  #price(model: string): Price {
    const price = Object.hasOwn(this.#prices.models, model) ? this.#prices.models[model]! : null;
    if (!price || !(price.input_per_mtok > 0) || !(price.output_per_mtok > 0)) throw new Error(`no price for the model ${model} in config/ai-prices.json`);
    return price;
  }

  /**
   * Sets the call's worst cost aside under the call's own id. `over`: it could take the day past the cap, or past what must
   * be left for a later call. `taken`: a call with this id may have been made already, so this one needs another id.
   */
  async reserve(id: string, model: string, promptBytes: number, maxTokens: number, keepMicro = 0): Promise<Reservation | 'taken' | 'over'> {
    if (promptBytes > MAX_PROMPT_BYTES) throw new RangeError(`a prompt of ${promptBytes} bytes is over the limit`);
    const micro = cost(this.#price(model), { in: promptBytes + OVERHEAD_TOKENS, out: maxTokens });
    const done = await this.#ledger.setAside(id, model, micro, this.#cap - keepMicro);
    return done === 'added' ? { id, model, micro } : done;
  }

  /** What the call cost. Without two usable counts the whole reservation is spent: it may have been billed. */
  async settle(r: Reservation, tokens: Tokens | null): Promise<number> {
    const micro = tokens && isCount(tokens.in) && isCount(tokens.out) ? cost(this.#price(r.model), tokens) : r.micro;
    await this.#ledger.settle(r.id, micro);
    return micro;
  }
}
