// The AI budgeter (AGT-006, OPS-040). Money is whole micro-dollars. Before a call it sets aside the most the call could
// cost; a call that could pass the cap is not made. After it, the API's own usage figures replace the guess.

export interface Price { input_per_mtok: number; output_per_mtok: number }
/** config/ai-prices.json. */
export interface Prices { models: Record<string, Price> }

export interface Tokens { in: number; out: number }
export interface Reservation { model: string; micro: number }

/** config/ai-prices.json holds prices for prompts of 100,000 tokens or fewer. A token is at least one byte, so this is inside it. */
export const MAX_PROMPT_BYTES = 100_000;
/** What the API adds of its own to explain the answer's format. Generous. */
const OVERHEAD_TOKENS = 1_000;

/** Dollars a million tokens are micro-dollars a token. Rounded up, and worked out in thousandths so 0.1 stays exact. */
function cost(price: Price, t: Tokens): number {
  return Math.ceil((t.in * Math.round(price.input_per_mtok * 1000) + t.out * Math.round(price.output_per_mtok * 1000)) / 1000);
}

export class Meter {
  readonly #cap: number;
  readonly #prices: Prices;
  #spent: number;
  #held = 0;

  /** `spentMicro` is what today's earlier calls cost, from `agent_calls`. `capUsd` is AI_DAILY_BUDGET_USD. */
  constructor(capUsd: number, spentMicro: number, prices: Prices) {
    if (!Number.isFinite(capUsd) || capUsd < 0) throw new RangeError('AI_DAILY_BUDGET_USD must be zero or more');
    if (!Number.isInteger(spentMicro) || spentMicro < 0) throw new RangeError('spend so far must be whole micro-dollars');
    this.#cap = Math.floor(capUsd * 1_000_000);
    this.#spent = spentMicro;
    this.#prices = prices;
  }

  get spentMicro(): number { return this.#spent; }

  #price(model: string): Price {
    const price = Object.hasOwn(this.#prices.models, model) ? this.#prices.models[model]! : null;
    if (!price || !(price.input_per_mtok > 0) || !(price.output_per_mtok > 0)) throw new Error(`no price for the model ${model} in config/ai-prices.json`);
    return price;
  }

  /** Null when the call could take the day past the cap, or past what must be left over for a later call. */
  reserve(model: string, promptBytes: number, maxTokens: number, keepMicro = 0): Reservation | null {
    if (promptBytes > MAX_PROMPT_BYTES) throw new RangeError(`a prompt of ${promptBytes} bytes is over the limit`);
    const micro = cost(this.#price(model), { in: promptBytes + OVERHEAD_TOKENS, out: maxTokens });
    if (this.#spent + this.#held + micro + keepMicro > this.#cap) return null;
    this.#held += micro;
    return { model, micro };
  }

  /** `tokens` is null when the call may have been billed but no usage came back: then the whole reservation is spent. */
  settle(r: Reservation, tokens: Tokens | null): number {
    const micro = tokens ? cost(this.#price(r.model), tokens) : r.micro;
    this.#held -= r.micro;
    this.#spent += micro;
    return micro;
  }
}

/** What the models have cost on this London day, over every run of it. */
export async function spentOn(db: D1Database, londonDate: string): Promise<number> {
  const row = await db.prepare('SELECT COALESCE(SUM(c.cost_micro_usd), 0) AS micro FROM agent_calls c JOIN runs r ON r.id = c.run_id WHERE r.london_date = ?').bind(londonDate).first<{ micro: number }>();
  return row?.micro ?? 0;
}
