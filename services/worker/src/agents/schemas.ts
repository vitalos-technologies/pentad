// What the three agents may answer (docs/31-agents.md section 4): numbers, ids from the sheet and words from closed lists, and no
// sentence. The same schemas are sent with the call as the structured output format, and every answer is parsed again here.
import { z } from 'zod';
import { REASON_KEYS } from './reasons.ts';
import { THEME_KEYS } from './themes.ts';

export const FundamentalsAnswer = z.strictObject({
  score: z.int().min(0).max(10),
  /** Up to three facts that carried the score, the most important first. */
  facts: z.array(z.string()),
  confidence: z.enum(['low', 'medium', 'high']),
});
export type FundamentalsAnswer = z.infer<typeof FundamentalsAnswer>;

export const SentimentAnswer = z.strictObject({
  labels: z.array(z.strictObject({ id: z.string(), label: z.enum(['bullish', 'bearish', 'neutral']) })),
  themes: z.array(z.strictObject({ id: z.string(), theme: z.enum(THEME_KEYS) })),
});
export type SentimentAnswer = z.infer<typeof SentimentAnswer>;

/** The size is read only for a buy, and code clamps it (ENG-051). */
export const ManagerAnswer = z.strictObject({
  decisions: z.array(z.strictObject({
    symbol: z.string(),
    action: z.enum(['buy', 'hold', 'sell']),
    weight_pct: z.number().nullish(),
    checks: z.array(z.enum(['fundamentals', 'sentiment', 'technicals'])),
    reason: z.enum(REASON_KEYS),
  })),
});
export type ManagerAnswer = z.infer<typeof ManagerAnswer>;

/**
 * The same as it is sent to the model: at least one check for each decision, which the API enforces. Without that the manager leaves the list empty for a name
 * it has no room for, and enough of those refuse the whole answer. An empty list that comes all the same is read, and costs that decision alone.
 */
const { element } = ManagerAnswer.shape.decisions;
export const ManagerFormat: z.ZodType<ManagerAnswer> = z.strictObject({ decisions: z.array(element.extend({ checks: element.shape.checks.min(1) })) });
