// From a research agent's validated answer to a signal (docs/30-engine-spec.md section 4). Code decides the signal; the
// model only scores or labels.
import type { Signal } from './technicals.ts';

export interface SignalRules {
  /** FUNDAMENTALS_PLUS_MIN, FUNDAMENTALS_MINUS_MAX. */
  scorePlusMin: number;
  scoreMinusMax: number;
  /** SENTIMENT_PLUS_MIN_PCT, SENTIMENT_MINUS_MAX_PCT, SENTIMENT_MIN_LABELLED. */
  bullishPlusMinPct: number;
  bullishMinusMaxPct: number;
  minLabelled: number;
}

export interface CheckSignal { signal: Exclude<Signal, 'none'>; label: string }

/** ENG-031: a whole score from 0 to 10. */
export function fundamentalsSignal(score: number, r: SignalRules): CheckSignal {
  if (!Number.isInteger(score) || score < 0 || score > 10) throw new RangeError(`not a score: ${score}`);
  const signal = score >= r.scorePlusMin ? '+' : score <= r.scoreMinusMax ? '-' : '=';
  const word = { '+': 'Positive', '=': 'Neutral', '-': 'Negative' }[signal];
  return { signal, label: `${word} · ${score}/10` };
}

export type NewsLabel = 'bullish' | 'bearish' | 'neutral';
/** `bullishPct` is for showing and scoring; null when no item took a side. */
export interface SentimentSignal extends CheckSignal { bullishPct: number | null }

/** ENG-032. The bands are compared on the counts, not on the rounded percentage. */
export function sentimentSignal(labels: readonly NewsLabel[], r: SignalRules): SentimentSignal {
  const bullish = labels.filter(l => l === 'bullish').length;
  const sided = bullish + labels.filter(l => l === 'bearish').length;
  if (labels.length < r.minLabelled || sided === 0) {
    return { signal: '=', label: 'Not enough news', bullishPct: null };
  }
  const bullishPct = Math.floor((bullish * 200 + sided) / (2 * sided)); // half up, in whole numbers
  const signal = bullish * 100 >= r.bullishPlusMinPct * sided ? '+' : bullish * 100 <= r.bullishMinusMaxPct * sided ? '-' : '=';
  return { signal, label: `${bullishPct}% bullish`, bullishPct };
}
