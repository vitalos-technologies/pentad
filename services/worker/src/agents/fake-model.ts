// A model that costs nothing and always says the same about the same sheet. For tests and for runs without a key: its
// verdicts mean nothing, and its answers go through the same validators as real ones.
import type { ManagerSheet } from './manager.ts';
import type { FactSheet } from './sheet.ts';
import { ModelFailure, type Model, type ModelReply, type ModelRequest } from './model.ts';

/** The sheet back out of the user turn, as a model would read it. */
export function readSheet(user: string): unknown {
  const m = /^<(sheet-[0-9a-f]+)>\n(.*)\n<\/\1>$/s.exec(user);
  if (!m) throw new ModelFailure('no sheet in the request');
  return JSON.parse(m[2]!);
}

/** About what a tokenizer would count. */
const tokens = (text: string): number => Math.ceil(text.length / 3.5);
export const fakeReply = (r: ModelRequest, answer: unknown): ModelReply => {
  const text = typeof answer === 'string' ? answer : JSON.stringify(answer);
  return { text, stop: 'end_turn', tokens: { in: tokens(r.system + r.user), out: tokens(text) } };
};

const spread = (text: string, over: number): number => Array.from(text).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % over;

/** Answers for the two research agents. A test passes its own `answer` to say something else. */
export const fakeModel = (answer: (sheet: FactSheet, r: ModelRequest) => unknown = plainAnswer): Model => r =>
  Promise.resolve().then(() => fakeReply(r, answer(readSheet(r.user) as FactSheet, r)));

export function plainAnswer(sheet: FactSheet, r: ModelRequest): unknown {
  if (r.schema.safeParse({ decisions: [] }).success) {
    return { decisions: (sheet as unknown as ManagerSheet).names.map(n => ({ symbol: n.symbol, action: n.eligible ? 'buy' : 'hold', ...(n.eligible ? { weight_pct: 4 } : {}), reason: 'Sample decision written without a model.', cited: n.checks.slice(0, 1).map(c => c.id) })) };
  }
  const ids = sheet.items.map(i => i.id);
  // Which agent is asking shows in the answer format, not in the prompt's wording.
  if (r.schema.safeParse({ labels: [], bull_case: 'x', bear_case: 'x', cited: [] }).success) {
    const labels = sheet.items.map(i => ({ id: i.id, label: (['bullish', 'bullish', 'bearish', 'neutral'] as const)[spread(sheet.symbol + i.id, 4)]! }));
    return { labels, bull_case: 'Bulls point to the latest news.', bear_case: 'Bears question the valuation.', cited: ids };
  }
  return { score: spread(sheet.symbol, 11), summary: 'Sample verdict written without a model.', short_reason: 'Sample verdict', cited: ids.slice(0, 3), confidence: 'low' };
}
