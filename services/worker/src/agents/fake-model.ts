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
    return { decisions: (sheet as unknown as ManagerSheet).names.map(n => {
      const plus = n.checks.filter(c => c.signal === '+').map(c => c.check.toLowerCase());
      if (n.eligible && plus.length >= 2) return { symbol: n.symbol, action: 'buy', weight_pct: 4, checks: plus, reason: plus.length === 3 ? 'all_agree' : 'two_agree' };
      return { symbol: n.symbol, action: 'hold', checks: plus.length >= 2 ? plus : ['technicals'], reason: plus.length >= 2 ? 'still_agree' : 'too_little' };
    }) };
  }
  // Which agent is asking shows in the answer format, not in the prompt's wording.
  if (r.schema.safeParse({ labels: [], themes: [] }).success) {
    return { labels: sheet.items.map(i => ({ id: i.id, label: (['bullish', 'bullish', 'bearish', 'neutral'] as const)[spread(sheet.symbol + i.id, 4)]! })), themes: [] };
  }
  // A score its own facts would bear out, whatever they are: in the middle.
  return { score: 4 + spread(sheet.symbol, 3), facts: sheet.items.slice(0, 2).map(i => i.id), confidence: 'low' };
}
