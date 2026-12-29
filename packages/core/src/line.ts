// Pentad's line, corrected for what a paper account may leave out (docs/34-journal-and-scorecard.md section 2, SCR-004).
// Pure. Prices, quantities and a dividend's cash for each share are in units of 1e-9, money in cents.
//
// The account's own figures are never changed. Beside them this keeps, for each share, the number the account is short of
// (below zero after a reverse split), and the cash that would be there. Both are worked out again from the start each time, so a
// split the provider lists late corrects the days since.
import { ONE } from './decimal.ts';
import { CENT } from './sizing.ts';

export interface LineClose { date: string; at: string; valueCents: bigint; positions: readonly { symbol: string; qty: bigint; price: bigint }[] }
export interface LineFill { symbol: string; side: 'buy' | 'sell'; qty: bigint; price: bigint; at: string }
/** `newRate` shares are held after for each `oldRate` before. */
export interface LineSplit { symbol: string; kind: string; exDate: string; newRate: bigint; oldRate: bigint }
/** `perShare` is null for what is no cash dividend in US dollars: a merger, a spin-off, another currency. */
export interface LineEvent { id: string; symbol: string; kind: string; exDate: string; perShare: bigint | null }
export interface LinePaid { id: string; symbol: string; cents: bigint; at: string }
export interface LineInput {
  /** Oldest first. The first is the start: nothing before it counts. */
  closes: readonly LineClose[];
  fills: readonly LineFill[];
  splits: readonly LineSplit[];
  events: readonly LineEvent[];
  /** Dividends the account did pay. */
  paid: readonly LinePaid[];
}

export type CorrectionKind = 'split' | 'split_followed' | 'sold' | 'dividend' | 'dividend_paid' | 'not_explained' | 'not_comparable';
/** From this close on `qty` more shares and `cents` more cash are counted. The last two kinds correct nothing and are a mark. */
export interface Correction { date: string; symbol: string; kind: CorrectionKind; exDate: string | null; source: string; qty: bigint; cents: bigint }
export interface Line { points: { date: string; valueCents: bigint; rawCents: bigint }[]; corrections: Correction[] }

const cents = (qty: bigint, price: bigint): bigint => roundDiv(qty * price, ONE * CENT);
/** To the nearest, half away from zero. */
const roundDiv = (a: bigint, b: bigint): bigint => (a < 0n ? -((-2n * a + b) / (2n * b)) : (2n * a + b) / (2n * b));
const apart = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a);
const dayOf = (at: string): string => at.slice(0, 10);

interface Share { raw: bigint; extra: bigint; owedCents: bigint; price: bigint | null }

export function correctedLine(input: LineInput): Line {
  const points: Line['points'] = [], corrections: Correction[] = [];
  const shares = new Map<string, Share>();
  const of = (symbol: string): Share => { let s = shares.get(symbol); if (!s) shares.set(symbol, s = { raw: 0n, extra: 0n, owedCents: 0n, price: null }); return s; };
  let cash = 0n, before: LineClose | null = null;

  for (const close of input.closes) {
    if (before && close.date <= before.date) throw new RangeError('the closes are not in order');
    const held = new Map(close.positions.map(p => [p.symbol, p]));
    if (before) {
      const since = before, inside = (at: string): boolean => at > since.at && at <= close.at;
            const names = new Set([...shares.keys(), ...held.keys()]);
      for (const symbol of [...names].sort()) {
        const s = of(symbol), add = (kind: CorrectionKind, exDate: string | null, source: string, qty: bigint, centsMore: bigint): void => {
          corrections.push({ date: close.date, symbol, kind, exDate, source, qty, cents: centsMore });
          s.extra += qty; cash += centsMore;
        };
        const due = (x: { symbol: string; exDate: string }): boolean => x.symbol === symbol && x.exDate > since.date && x.exDate <= close.date;
        const fills = input.fills.filter(f => f.symbol === symbol && inside(f.at)).sort((a, b) => (a.at < b.at ? -1 : 1));
        // One day after another: what is held at its opening has the split and the dividend, and then the day's fills come.
        const days = [...new Set([...input.splits.filter(due).map(x => x.exDate), ...input.events.filter(due).map(x => x.exDate), ...fills.map(f => dayOf(f.at))])].sort();
        const splits = input.splits.filter(due);
        if (splits.some(x => x.newRate <= 0n || x.oldRate <= 0n)) throw new RangeError('a split needs two rates above zero');
        const times = (qty: bigint, x: LineSplit): bigint => roundDiv(qty * x.newRate, x.oldRate);
        // Did the account carry the splits out? What it holds at the end tells: the number with the splits, or without them.
        const now = held.get(symbol)?.qty ?? 0n;
        const end = (carried: boolean): bigint => days.reduce((qty, day) => fills.filter(x => dayOf(x.at) === day).reduce((q, x) => (x.side === 'buy' ? q + x.qty : q - x.qty),
          carried ? splits.filter(x => x.exDate === day).reduce(times, qty) : qty), s.raw);
        const carried = splits.length > 0 && end(false) !== now && apart(end(true), now) < ONE; // a rest of less than a share may be paid out in cash
        for (const day of days) {
          for (const e of input.events.filter(x => due(x) && x.exDate === day)) {
            const qty = s.raw + s.extra;
            if (qty === 0n) continue;
            if (e.perShare === null) { add('not_comparable', day, e.id, 0n, 0n); continue; }
            const owed = cents(qty, e.perShare);
            add('dividend', day, e.id, 0n, owed);
            s.owedCents += owed;
          }
          for (const x of splits.filter(y => y.exDate === day)) {
            // Carried out, only what was missing before it grows; otherwise all that the account did not add is missing now.
            const more = carried ? times(s.extra, x) - s.extra : times(s.raw + s.extra, x) - s.raw - s.extra;
            if (carried) s.raw = times(s.raw, x);
            if (more !== 0n) add('split', day, `${x.kind}:${x.exDate}`, more, 0n);
          }
          for (const f of fills.filter(x => dayOf(x.at) === day)) {
            // The account sells what it has. The shares it is short of go with them, in the same part and at the same price.
            if (f.side === 'sell' && s.extra !== 0n && s.raw > 0n) {
              const part = f.qty >= s.raw ? s.extra : roundDiv(s.extra * f.qty, s.raw);
              add('sold', null, f.at, -part, cents(part, f.price));
            }
            s.raw += f.side === 'buy' ? f.qty : -f.qty;
          }
        }
        if (now !== s.raw && !(carried && apart(now, s.raw) < ONE)) {
          if (s.extra !== 0n && apart(now, s.raw + s.extra) < ONE) add('split_followed', null, close.date, -s.extra, 0n); // carried out some days late
          else add('not_explained', null, close.date, 0n, 0n);
        }
        s.raw = now;
        for (const p of input.paid.filter(x => x.symbol === symbol && inside(x.at))) {
          const back = p.cents < s.owedCents ? p.cents : s.owedCents; // it is in the account's own figure now
          if (back > 0n) { add('dividend_paid', null, p.id, 0n, -back); s.owedCents -= back; }
        }
      }
    } else for (const p of close.positions) of(p.symbol).raw = p.qty;

    let more = cash;
    for (const [symbol, s] of shares) {
      s.price = held.get(symbol)?.price ?? s.price;
      if (s.extra !== 0n) {
        if (s.price === null) throw new RangeError(`no price for ${symbol}`);
        more += cents(s.extra, s.price);
      }
    }
    points.push({ date: close.date, valueCents: close.valueCents + more, rawCents: close.valueCents });
    before = close;
  }
  return { points, corrections };
}
