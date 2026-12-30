// The budgeter (DAT-004): keeps each provider's calls apart, inside its minute and inside its day. The figures are in
// config/providers.json; what was already used comes from raw_fetches.
import type { Usage } from '../storage/raw.ts';

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}
export const realClock: Clock = { now: () => Date.now(), sleep: ms => new Promise(done => { setTimeout(done, ms); }) };

export interface Allowance { min_gap_ms: number; per_minute: number; per_day: number }

const utcDay = (ms: number): number => Math.floor(ms / 86_400_000);

/** The longest any call waits because the provider asked. Beyond it the call is given up. */
export const MAX_HOLD_MS = 60_000;

export class Budget {
  readonly #allowance: Allowance;
  readonly #clock: Clock;
  readonly #recent: number[];
  #today: number;
  #heldUntil = 0;
  #day: number;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(allowance: Allowance, used: Usage, clock: Clock) {
    this.#allowance = allowance;
    this.#clock = clock;
    this.#recent = [...used.lastMinute];
    this.#today = used.today;
    this.#day = utcDay(clock.now());
  }

  /** The provider asked us to wait: every call to it waits, not only the one it answered. */
  hold(ms: number): void {
    this.#heldUntil = Math.max(this.#heldUntil, this.#clock.now() + ms);
  }

  /** Waits for this call's turn, but not to `until` or beyond. Anything but 'go' means the call must not be made: the day is used up, or the wait is too long. */
  take(until = Infinity): Promise<'go' | 'allowance' | 'held'> {
    // One at a time, or two callers would both see the same free place.
    const turn = this.#queue.then(() => this.#next(until));
    this.#queue = turn;
    return turn;
  }

  async #next(until: number): Promise<'go' | 'allowance' | 'held'> {
    const { min_gap_ms, per_minute, per_day } = this.#allowance;
    for (;;) {
      const now = this.#clock.now();
      if (utcDay(now) !== this.#day) { this.#day = utcDay(now); this.#today = 0; }
      if (this.#today >= per_day) return 'allowance';
      const held = this.#heldUntil - now;
      if (held > MAX_HOLD_MS) return 'held';
      while (this.#recent.length && this.#recent[0]! <= now - 60_000) this.#recent.shift();
      const last = this.#recent.at(-1);
      const gap = last === undefined ? 0 : last + min_gap_ms - now;
      const full = this.#recent.length >= per_minute ? this.#recent[this.#recent.length - per_minute]! + 60_000 - now : 0;
      const wait = Math.max(gap, full, held);
      if (wait <= 0) {
        this.#recent.push(now);
        this.#today++;
        return 'go';
      }
      if (now + wait >= until) return 'held';
      await this.#clock.sleep(wait);
    }
  }
}
