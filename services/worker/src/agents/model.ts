// The one door to the model (AGT-001 to AGT-003). A request has a fixed prompt, one block of data and an answer format.
// It has no field for tools, so no agent can be given any (AGT-041).
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';
import { isCount, type Tokens } from './meter.ts';

export interface ModelRequest {
  model: string;
  system: string;
  user: string;
  schema: z.ZodType;
  maxTokens: number;
  /** Thinking counts against `maxTokens`. Haiku 5.5 can turn it off; Sonnet 5.6 cannot, and is given room for it. */
  thinking: boolean;
  timeoutMs: number;
}

/** The API answered. `text` is null unless it finished normally with something to read. */
export interface ModelReply { text: string | null; stop: string; tokens: Tokens }

/** The API did not answer. */
export class ModelFailure extends Error {
  /** Trying the same call again could help. */
  readonly retry: boolean;
  /** The call may have been billed although no usage came back. */
  readonly maybeBilled: boolean;
  readonly retryAfterMs: number;
  /** `what` is a short name of our own, never the provider's message, which can quote the request. */
  constructor(what: string, over: { retry?: boolean; maybeBilled?: boolean; retryAfterMs?: number } = {}) {
    super(what);
    this.name = 'ModelFailure';
    this.retry = over.retry ?? false;
    this.maybeBilled = over.maybeBilled ?? false;
    this.retryAfterMs = over.retryAfterMs ?? 0;
  }
}

export type Model = (request: ModelRequest) => Promise<ModelReply>;

function failure(error: unknown): ModelFailure {
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new ModelFailure('timed out', { retry: true, maybeBilled: true });
  if (error instanceof Anthropic.APIConnectionError) return new ModelFailure('no connection', { retry: true, maybeBilled: true });
  if (error instanceof Anthropic.APIError) {
    const status = error.status as number | undefined;
    if (status === undefined) return new ModelFailure('broken answer', { retry: true, maybeBilled: true });
    const seconds = Number((error.headers as Headers | undefined)?.get('retry-after') ?? 0);
    return new ModelFailure(`HTTP ${status}`, {
      retry: status === 408 || status === 409 || status === 429 || status >= 500, maybeBilled: status >= 500 && status !== 529,
      retryAfterMs: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0,
    });
  }
  return new ModelFailure('broken answer', { retry: true, maybeBilled: true });
}

/** Written here, so that no variable of the environment can send the key anywhere else. */
const API = 'https://api.anthropic.com';

/** `fetcher` is for tests. The SDK's own retries are off, because every try has to pass the meter first. */
export function anthropicModel(apiKey: string, fetcher?: typeof fetch): Model {
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set');
  const client = new Anthropic({ apiKey, authToken: null, baseURL: API, maxRetries: 0, logLevel: 'off', ...(fetcher ? { fetch: fetcher } : {}) });
  return async r => {
    try {
      const m = await client.messages.create({
        model: r.model, max_tokens: r.maxTokens, system: r.system, messages: [{ role: 'user', content: r.user }],
        thinking: r.thinking ? { type: 'adaptive' } : { type: 'disabled' },
        output_config: { effort: 'low', format: zodOutputFormat(r.schema) },
      }, { timeout: r.timeoutMs });
      const text = m.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).at(-1) ?? '';
      const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = m.usage;
      const read = [input_tokens, cache_creation_input_tokens ?? 0, cache_read_input_tokens ?? 0];
      return {
        text: m.stop_reason === 'end_turn' && text.trim() ? text : null,
        stop: m.stop_reason === 'end_turn' && !text.trim() ? 'empty answer' : (m.stop_reason ?? 'no stop reason'),
        // Nothing is cached today; if it ever is, it is counted at the full price and not missed. One bad count spoils the
        // sum, so that it cannot hide in it; the meter then takes the worst cost.
        tokens: { in: read.every(isCount) ? read.reduce((a, b) => a + b) : NaN, out: output_tokens },
      };
    } catch (error) {
      throw failure(error);
    }
  };
}
