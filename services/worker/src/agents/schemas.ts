// What the three agents may answer (docs/31-agents.md section 4). The same schemas are sent with the call as the
// structured output format. The API does not enforce lengths, so these are always parsed again here.
import { z } from 'zod';

const text = (max: number): z.ZodString => z.string().regex(/\S/).max(max);
const cited = z.array(z.string());

export const FundamentalsAnswer = z.strictObject({
  score: z.int().min(0).max(10),
  summary: text(220),
  short_reason: text(60),
  cited,
  confidence: z.enum(['low', 'medium', 'high']),
});
export type FundamentalsAnswer = z.infer<typeof FundamentalsAnswer>;

export const SentimentAnswer = z.strictObject({
  labels: z.array(z.strictObject({ id: z.string(), label: z.enum(['bullish', 'bearish', 'neutral']) })),
  bull_case: text(110),
  bear_case: text(110),
  cited,
});
export type SentimentAnswer = z.infer<typeof SentimentAnswer>;

/** The size is read only for a buy, and code clamps it (ENG-051). */
export const ManagerAnswer = z.strictObject({
  decisions: z.array(z.strictObject({
    symbol: z.string(),
    action: z.enum(['buy', 'hold', 'sell']),
    weight_pct: z.number().nullish(),
    reason: text(140),
    cited,
  })),
});
export type ManagerAnswer = z.infer<typeof ManagerAnswer>;
