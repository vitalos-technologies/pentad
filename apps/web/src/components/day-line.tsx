import type { ReactNode } from 'react';
import type { Bars } from '@pentad/shared/schemas';
import { ukClock, ukDay } from '@pentad/core/format';
import { endOf, innerEnd, isLive, lineOf, useLines, type Priced } from '../lines.ts';
import { useTimer } from '../now.ts';
import { Spark } from './parts.tsx';

const NONE = { points: [] };
/**
 * The line of a name's day, from prices within it, that ends at the price beside it (APP-303): shares over New York's session, coins over the last
 * 24 hours. It reads the lines itself, once for the whole app. `of` is the row as the answer has it. While there is no line its place stays empty.
 */
export const DayLine = ({ of, width, height }: { of: Priced; width?: number; height?: number }) => {
  const line = lineOf(useLines(), of) ?? NONE, { works } = useTimer();
  return <Spark line={line} up={of.change_bps === null ? Number(of.price) >= (line.points[0]?.[1] ?? 0) : of.change_bps >= 0} live={works && isLive(of)} {...(width && { width })} {...(height && { height })} />;
};

/** Of a chart in finer bars. */
export const stepWords = (step: number): string => (step < 60 ? `${step} minutes` : `${step / 60} hours`);
/** "18:20", or "31 Dec, 21:00" on another day. */
export const clockOn = (at: string, asOf: string): string => `${ukDay(at, asOf) === ukDay(asOf, asOf) ? '' : `${ukDay(at, asOf)}, `}${ukClock(at)}`;
/** "Lines to 18:20 UK", for the head of a list, where a price on it is later than the end of its line. */
export const LineTime = ({ of, asOf }: { of: readonly Priced[]; asOf: string }) => { const end = endOf(useLines(), of); return end && <p className="at line-time">{`${end.coins ? 'Coin lines' : 'Lines'} to ${clockOn(end.at, asOf)} UK`}</p>; };

/** Under a chart in finer bars: up to when it goes, where the price over it is later. */
export const Until = ({ of, candles = false }: { of: Bars; candles?: boolean }) => { const end = of.step ? innerEnd(of) : null; return <span>{end && `${candles ? 'Candles' : 'Line'} to ${clockOn(end, of.as_of)} UK`}</span>; };
/** The same with the two ends of its time at its sides. */
export const ChartTime = ({ of: { bars, session, priced_at: at, as_of }, children }: { of: Bars; children: ReactNode }) => {
  const last = session && (session.to.slice(0, 10) !== session.from.slice(0, 10) && at && at > session.to ? at : session.to);
  return <div className="at chart-ends"><span>{session ? clockOn(session.from, as_of) : ukDay(bars[0]!.at, as_of)}</span>{children}<span>{last ? `${ukClock(last)} UK` : ukDay(bars.at(-1)!.at, as_of)}</span></div>;
};
