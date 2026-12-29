// One question to one agent, from sheet to checked answer: the wrapping (AGT-040), the budget (AGT-006), the retries
// (AGT-005, AGT-023) and a record of every call (AGT-004). It writes nothing: the caller stores the records.
import type { z } from 'zod';
import type { Meter } from './meter.ts';
import { ModelFailure, type Model } from './model.ts';
import type { Validated } from './validate.ts';

export interface Clock { now(): number; sleep(ms: number): Promise<void> }

export interface AgentSetup<T> {
  agent: 'fundamentals' | 'sentiment' | 'manager';
  model: string;
  system: string;
  promptVersion: string;
  schema: z.ZodType<T>;
  maxTokens: number;
  thinking: boolean;
  timeoutMs: number;
  /** Micro-dollars this agent must leave under the cap: research leaves enough for the manager. */
  keepMicro: number;
}

/** One row of `agent_calls`, without its ids. */
export interface CallRecord {
  agent: string;
  model: string;
  prompt_version: string;
  sheet_hash: string;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_micro_usd: number | null;
  latency_ms: number | null;
  outcome: 'ok' | 'rejected' | 'error' | 'skipped_budget';
  reject_reason: string | null;
}

export type Asked<T> = { answer: T; calls: CallRecord[] } | { answer: null; why: 'rejected' | 'error' | 'budget'; calls: CallRecord[] };

const BACKOFF_MS = [1_000, 4_000];
const MAX_WAIT_MS = 30_000;

export const newMarker = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

/** The sheet as data, between tags nobody could have written in advance. Null when its text holds the marker. */
export function wrapSheet(sheet: unknown, marker: string): string | null {
  const json = JSON.stringify(sheet);
  if (json.includes(marker)) return null;
  // No "<" survives, so nothing inside can look like a tag.
  const text = `<sheet-${marker}>\n${json.replace(/</g, '\\u003c')}\n</sheet-${marker}>`;
  return text.split(marker).length === 3 ? text : null;
}

/** `T` is what the validator hands back, which may be more than the bare answer. */
export async function ask<S, T>(
  setup: AgentSetup<S>, sheet: unknown, sheetHash: string, validate: (raw: string) => Validated<T>,
  deps: { model: Model; meter: Meter; clock: Clock; marker?: () => string },
): Promise<Asked<T>> {
  const calls: CallRecord[] = [];
  const record = (outcome: CallRecord['outcome'], reason: string | null, over: Partial<CallRecord> = {}): void => {
    calls.push({
      agent: setup.agent, model: setup.model, prompt_version: setup.promptVersion, sheet_hash: sheetHash,
      tokens_in: null, tokens_out: null, cost_micro_usd: null, latency_ms: null, outcome, reject_reason: reason, ...over,
    });
  };
  let errors = 0, rejections = 0;
  for (;;) {
    const user = wrapSheet(sheet, (deps.marker ?? newMarker)());
    if (user === null) { record('error', 'the sheet holds the marker'); return { answer: null, why: 'error', calls }; }
    const bytes = new TextEncoder().encode(setup.system + user).length;
    const held = deps.meter.reserve(setup.model, bytes, setup.maxTokens, setup.keepMicro);
    if (!held) { record('skipped_budget', null); return { answer: null, why: 'budget', calls }; }

    const started = deps.clock.now();
    let wait = 0;
    try {
      const reply = await deps.model({ model: setup.model, system: setup.system, user, schema: setup.schema, maxTokens: setup.maxTokens, thinking: setup.thinking, timeoutMs: setup.timeoutMs });
      const spent = { tokens_in: reply.tokens.in, tokens_out: reply.tokens.out, cost_micro_usd: deps.meter.settle(held, reply.tokens), latency_ms: deps.clock.now() - started };
      if (reply.text !== null) {
        const checked = validate(reply.text);
        if (checked.ok) { record('ok', null, spent); return { answer: checked.answer, calls }; }
        record('rejected', checked.detail ? `${checked.reason}: ${checked.detail}` : checked.reason, spent);
        // One clean retry with the same input. The model is never told what was wrong.
        if (++rejections > 1) return { answer: null, why: 'rejected', calls };
        continue;
      }
      record('error', reply.stop, spent);
    } catch (error) {
      if (!(error instanceof ModelFailure)) { deps.meter.settle(held, null); throw error; }
      const cost = deps.meter.settle(held, error.maybeBilled ? null : { in: 0, out: 0 });
      record('error', error.message, { cost_micro_usd: cost, latency_ms: deps.clock.now() - started });
      if (!error.retry) return { answer: null, why: 'error', calls };
      wait = error.retryAfterMs;
    }
    const pause = BACKOFF_MS[errors++];
    if (pause === undefined) return { answer: null, why: 'error', calls };
    await deps.clock.sleep(Math.min(Math.max(pause, wait), MAX_WAIT_MS));
  }
}
