// From a research agent's validated answer to a signal (docs/30-engine-spec.md section 4). Code decides the signal; the
// model only scores or labels.
import type { Signal } from './technicals.ts';

export interface SignalRules {
  /** FUNDAMENTALS_PLUS_MIN, FUNDAMENTALS_MINUS_MAX. */
  scorePlusMin: number;
  scoreMinusMax: number;
  /** SENTIMENT_PLUS_MIN_PCT, SENTIMENT_MINUS_MAX_PCT, SENTIMENT_MIN_LABELLED, SENTIMENT_BURST_HOURS, SENTIMENT_BURST_MAX, SENTIMENT_MIN_SIDED. */
  bullishPlusMinPct: number;
  bullishMinusMaxPct: number;
  minLabelled: number;
  burstHours: number;
  burstMax: number;
  minSided: number;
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

/** All labels alike. The bands are compared on the counts, not on the rounded percentage. */
export function newsShare(labels: readonly NewsLabel[], r: SignalRules): SentimentSignal {
  const bullish = labels.filter(l => l === 'bullish').length;
  const sided = bullish + labels.filter(l => l === 'bearish').length;
  if (labels.length < r.minLabelled || sided === 0) {
    return { signal: '=', label: 'Not enough news', bullishPct: null };
  }
  const bullishPct = Math.floor((bullish * 200 + sided) / (2 * sided)); // half up, in whole numbers
  const signal = bullish * 100 >= r.bullishPlusMinPct * sided ? '+' : bullish * 100 <= r.bullishMinusMaxPct * sided ? '-' : '=';
  return { signal, label: `${bullishPct}% bullish`, bullishPct };
}

/** A labelled story and when it was published, in milliseconds. */
export interface Story { label: NewsLabel; at: number }
const HOUR = 3_600_000;
/** From the oldest on, at most `most` stories of one direction within `hours`: news of a few hours is mostly one event told many times. */
export function capped(stories: readonly Story[], hours: number, most: number): Story[] {
  const kept: Story[] = [];
  for (const s of [...stories].sort((a, b) => a.at - b.at)) if (kept.filter(k => k.label === s.label && s.at - k.at <= hours * HOUR).length < most) kept.push(s);
  return kept;
}
/** Without the bullish stories of the `hours` that hold most of them. */
export function withoutBurst(stories: readonly Story[], hours: number): Story[] {
  const times = stories.filter(s => s.label === 'bullish').map(s => s.at).sort((a, b) => a - b), span = hours * HOUR;
  let from = 0, most = 0;
  for (const [i, start] of times.entries()) {
    let end = i;
    while (end < times.length && times[end]! - start <= span) end++;
    if (end - i > most) { most = end - i; from = start; }
  }
  return stories.filter(s => s.label !== 'bullish' || s.at < from || s.at - from > span);
}

export interface MoodSignal extends SentimentSignal {
  /** Why the share shown is not the one of all stories: the cap, or too few stories left that take a side. */
  lessened: 'cap' | 'too few' | null;
  /** The bullish share without the busiest hours of good news, rounded up; null when fewer than `minSided` stories are left. For `hidesAWarning`. */
  withoutBurstPct: number | null;
}
/**
 * ENG-032, ADR-022. A '+' needs two counts: all stories alike, and at most a few of one direction within some hours, with enough
 * left that take a side. The second can take a '+' away and never makes one. A '-' and a plain '=' are those of all stories.
 */
export function sentimentSignal(stories: readonly Story[], r: SignalRules): MoodSignal {
  if (stories.some(s => !Number.isFinite(s.at))) throw new RangeError('a story without a time');
  /** Only stories that take a side can make up the number: neutral ones cost nobody anything. */
  const sided = (some: readonly Story[]): NewsLabel[] | null => { const labels = some.map(s => s.label).filter(l => l !== 'neutral'); return labels.length < r.minSided ? null : labels; };
  const all = newsShare(stories.map(s => s.label), r), quiet = sided(withoutBurst(stories, r.burstHours));
  const withoutBurstPct = quiet && Math.ceil((100 * quiet.filter(l => l === 'bullish').length) / quiet.length);
  if (all.signal !== '+') return { ...all, lessened: null, withoutBurstPct };
  const left = sided(capped(stories, r.burstHours, r.burstMax));
  if (!left) return { signal: '=', label: 'Not enough news', bullishPct: null, lessened: 'too few', withoutBurstPct };
  const second = newsShare(left, { ...r, minLabelled: r.minSided }), lower = second.bullishPct! < all.bullishPct!;
  return { ...(lower ? second : all), signal: second.signal === '+' ? '+' : '=', lessened: lower ? 'cap' : null, withoutBurstPct };
}
/** ENG-040: a burst of good news may not make a name buyable whose other news is negative. Buys only: the signal stays what it is. */
export const hidesAWarning = (withoutBurstPct: number | null, r: SignalRules): boolean => withoutBurstPct !== null && withoutBurstPct <= r.bullishMinusMaxPct;
