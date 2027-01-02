// What Pentad Learn is made of: five paths, one for each blade of the mark, in the order a new user needs them. How a lesson is written
// stands in design/screens/67-lesson.md.
import type { ReactNode } from 'react';
import type { IconName } from '../components/icon.tsx';
import type { SketchOf } from './sketch.tsx';
import aCoin from './lessons/a-coin.tsx';
import aShare from './lessons/a-share.tsx';
import candles from './lessons/candles.tsx';
import costs from './lessons/costs.tsx';
import howMuch from './lessons/how-much.tsx';
import limitOrders from './lessons/limit-orders.tsx';
import losses from './lessons/losses.tsx';
import notFilled from './lessons/not-filled.tsx';
import openingHours from './lessons/opening-hours.tsx';
import paperMoney from './lessons/paper-money.tsx';
import spread from './lessons/spread.tsx';
import stopLoss from './lessons/stop-loss.tsx';
import theAverage from './lessons/the-average.tsx';
import theLimits from './lessons/the-limits.tsx';
import theLine from './lessons/the-line.tsx';
import theManager from './lessons/the-manager.tsx';
import theScorecard from './lessons/the-scorecard.tsx';
import threeChecks from './lessons/three-checks.tsx';
import volume from './lessons/volume.tsx';
import whyPricesMove from './lessons/why-prices-move.tsx';

/** One thought, with a picture: a price, rows of figures, or a drawing of its own. */
export interface Say { kind: 'say'; title: string; text: string; picture: SketchOf | { rows: readonly (readonly [string, string])[] } | { Own: () => ReactNode } }
/** Something to move with a finger. */
export interface Try { kind: 'try'; title: string; text: string; Play: () => ReactNode }
/** A question. The answer says why, whichever was tapped. */
export interface Ask { kind: 'ask'; title: string; answers: readonly [string, string, string]; right: 0 | 1 | 2; why: string }
export type Card = Say | Try | Ask;
export interface Lesson {
  id: string;
  title: string;
  cards: readonly Card[];
  /** What is left when the rest is forgotten. */
  keep: string;
  /** The article of Help that says more, with its topic. Help's own texts aren't loaded for it: together with Learn they are too much for a first page (APP-011). */
  more: string;
}
export interface Path { id: string; title: string; blade: 'lime' | 'amber' | 'cyan' | 'purple' | 'mint'; icon: IconName; lessons: readonly Lesson[] }

export const PATHS: readonly Path[] = [
  { id: 'first', title: 'First steps', blade: 'lime', icon: 'compass', lessons: [aShare, aCoin, whyPricesMove, paperMoney] },
  { id: 'charts', title: 'Read a chart', blade: 'amber', icon: 'chart-candlestick', lessons: [theLine, candles, theAverage, volume] },
  { id: 'orders', title: 'Buy and sell', blade: 'cyan', icon: 'arrow-left-right', lessons: [limitOrders, notFilled, openingHours, costs] },
  { id: 'pentad', title: 'How Pentad decides', blade: 'purple', icon: 'agents', lessons: [threeChecks, theManager, theLimits, theScorecard] },
  { id: 'protect', title: 'Protect your money', blade: 'mint', icon: 'shield-check', lessons: [stopLoss, howMuch, spread, losses] },
];
export const LESSONS: readonly (readonly [path: Path, lesson: Lesson])[] = PATHS.flatMap(p => p.lessons.map(l => [p, l] as const));
export const lessonPath = (id: string): string => `/learn/${id}`;
