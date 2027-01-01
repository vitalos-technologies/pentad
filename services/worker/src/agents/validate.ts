// The validators (docs/31-agents.md section 5). Pure: text in, verdict out. A failure drops the whole answer; nothing here repairs or
// explains anything back to the model (AGT-023). An answer holds no sentence, so there is none to check: the words of a verdict
// are written here too, by code, from what the answer picked (ADR-021). No text of the model is ever kept, not even in a reason.
import type { z } from 'zod';
import { fundamentalsSignal, type SignalRules } from '@pentad/core/signals';
import { FundamentalsAnswer, SentimentAnswer } from './schemas.ts';
import type { FactItem, FactSheet, SheetItem } from './sheet.ts';
import { THEMES, namesOf, themesIn, type ThemeKey } from './themes.ts';
import { STRONGEST, fundamentalsWords, sentimentWords, told } from './write.ts';

export type RejectReason = 'not valid JSON' | 'does not match the schema' | 'an id that is not on the sheet' | 'an id twice' | 'no fact chosen' | 'too many facts chosen' | 'labels are not one per item' | 'the score goes against the figures' | 'the decisions do not hold' | 'the statements do not hold';
export type Validated<T> = { ok: true; answer: T } | { ok: false; reason: RejectReason; /** For the journal, in our own words. */ detail: string };
export const fail = (reason: RejectReason, detail = ''): { ok: false; reason: RejectReason; detail: string } => ({ ok: false, reason, detail });

export function parseAnswer<T>(raw: string, schema: z.ZodType<T>): Validated<T> {
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return fail('not valid JSON'); }
  const got = schema.safeParse(json);
  if (got.success) return { ok: true, answer: got.data };
  const issue = got.error.issues[0]!;
  return fail('does not match the schema', `${issue.path.join('.') || 'answer'}: ${issue.code}`);
}

const byId = <T extends SheetItem>(items: readonly T[]): Map<string, T> => {
  const all = new Map(items.map(i => [i.id, i]));
  if (all.size !== items.length) throw new Error('two items on the sheet share an id');
  return all;
};
const isFact = (i: SheetItem): i is FactItem => 'fact' in i;

export interface FundamentalsVerdict { score: number; confidence: FundamentalsAnswer['confidence']; summary: string; short_reason: string; cited: string[] }
const MOST_FACTS = 3;
export function validateFundamentals(raw: string, sheet: FactSheet, rules: SignalRules): Validated<FundamentalsVerdict> {
  const got = parseAnswer(raw, FundamentalsAnswer);
  if (!got.ok) return got;
  const { score, facts, confidence } = got.answer, items = byId(sheet.items.filter(isFact)), chosen = facts.map(id => items.get(id));
  if (!facts.length) return fail('no fact chosen');
  if (facts.length > MOST_FACTS) return fail('too many facts chosen');
  if (new Set(facts).size !== facts.length) return fail('an id twice');
  if (!chosen.every(i => i !== undefined)) return fail('an id that is not on the sheet');
  const good = (i: FactItem): number => told(i).good, { signal } = fundamentalsSignal(score, rules);
  // The side the score takes, or for one in the middle the side of the facts it rests on.
  const ways = new Set(chosen.map(good).filter(g => g !== 0)), side = signal === '+' ? 1 : signal === '-' ? -1 : ways.size === 1 ? [...ways][0]! : 0;
  const allWays = new Set([...items.values()].map(good).filter(g => g !== 0));
  if (signal !== '=' && ((ways.size === 1 && ways.has(-side)) || !allWays.has(side))) return fail('the score goes against the figures', `score ${score}`);
  // What speaks against it is always said, whether or not the model mentioned it.
  const others = side === 0 || ways.has(-side) ? [] : [...items.values()].filter(i => good(i) === -side);
  const other = STRONGEST.map(key => others.find(i => i.fact === key)).find(i => i !== undefined) ?? null;
  return { ok: true, answer: { score, confidence, ...fundamentalsWords(chosen, other), cited: [...facts, ...(other ? [other.id] : [])] } };
}

export interface SentimentVerdict { labels: SentimentAnswer['labels']; text: string; /** The stories the kept themes rest on. */ cited: string[]; themes: ThemeKey[]; /** Themes the headline did not bear out. */ dropped: number }
export function validateSentiment(raw: string, sheet: FactSheet): Validated<SentimentVerdict> {
  const got = parseAnswer(raw, SentimentAnswer);
  if (!got.ok) return got;
  const { labels, themes } = got.answer, items = byId(sheet.items);
  if (![...labels, ...themes].every(l => items.has(l.id))) return fail('an id that is not on the sheet');
  // One label for each item: a repeated or missing one would move the bullish share.
  if (labels.length !== items.size || new Set(labels.map(l => l.id)).size !== labels.length) return fail('labels are not one per item', `${labels.length} labels for ${items.size} items`);
  const names = namesOf(sheet), said = new Map(sheet.items.map(i => [i.id, 'headline' in i ? themesIn(i.headline, names, sheet.as_of) : []])), labelOf = new Map(labels.map(l => [l.id, l.label]));
  const kept: { id: string; theme: ThemeKey }[] = [];
  for (const { id, theme } of themes) {
    const fits = labelOf.get(id) === (THEMES[theme].side === 'bull' ? 'bullish' : 'bearish');
    // One theme a story, and one mention a theme.
    if (fits && said.get(id)!.includes(theme) && !kept.some(k => k.id === id || k.theme === theme)) kept.push({ id, theme });
  }
  const counted = kept.map(({ theme }) => ({ theme, count: [...said.values()].filter(t => t.includes(theme)).length }));
  return { ok: true, answer: { labels, text: sentimentWords(counted, labels.map(l => l.label)), cited: kept.map(k => k.id), themes: kept.map(k => k.theme), dropped: themes.length - kept.length } };
}
