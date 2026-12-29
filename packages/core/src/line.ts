// Pentad's line, corrected for what a paper account may leave out (docs/34-journal-and-scorecard.md section 2, SCR-004).
// Pure. Prices, quantities and a dividend's cash for each share are in units of 1e-9, money in cents.
//
// The account's own figures are never changed. Beside them this keeps, for each share, the number the account is short of
// (below zero after a reverse split), and the cash that would be there. Both are worked out again from the start each time, so a
// split the provider lists late corrects the days since.
import { ONE } from './decimal.ts';
import { CENT } from './sizing.ts';

export interface LineClose { date: string; at: string; valueCents: bigint; positions: readonly { symbol: string; qty: bigint; /** Null when the broker gave none. */ price: bigint | null }[] }
export interface LineFill { symbol: string; side: 'buy' | 'sell'; qty: bigint; price: bigint; at: string }
/** `newRate` shares are held after for each `oldRate` before. */
export interface LineSplit { symbol: string; kind: string; exDate: string; newRate: bigint; oldRate: bigint }
/** `perShare` is null for what is no cash dividend in US dollars: a merger, a spin-off, another currency. */
export interface LineEvent { id: string; symbol: string; kind: string; exDate: string; perShare: bigint | null }
export interface LinePaid { id: string; symbol: string; cents: bigint; at: string }
/**
 * Money or shares that came in (above zero) or went out from outside: never a gain or a loss. `at` is a time, or a day when the
 * broker gives no more. `cents` is null for shares, which count at that close's price. `clear` is false for what may be something else.
 */
export interface LinePayment { id: string; at: string; cents: bigint | null; shares: { symbol: string; qty: bigint } | null; clear: boolean }
export interface LineInput {
  /** Oldest first. The first is the start: nothing before it counts. */
  closes: readonly LineClose[];
  fills: readonly LineFill[];
  splits: readonly LineSplit[];
  events: readonly LineEvent[];
  /** Dividends the account did pay. */
  paid: readonly LinePaid[];
  payments: readonly LinePayment[];
}

export type CorrectionKind = 'split' | 'split_followed' | 'sold' | 'dividend' | 'dividend_paid' | 'paid_in' | 'paid_out' | 'not_explained' | 'not_comparable';
/** From this close on `qty` more shares and `cents` more cash are counted. A payment's cents are what that day's return leaves out. The last two kinds correct nothing and are a mark. */
export interface Correction { date: string; symbol: string; kind: CorrectionKind; exDate: string | null; source: string; qty: bigint; cents: bigint }
/** `valueCents` starts at the account's value and goes on by each day's return without the payments: with none, it is what the account is worth. */
export interface Line { points: { date: string; valueCents: bigint; rawCents: bigint }[]; corrections: Correction[] }

const cents = (qty: bigint, price: bigint): bigint => roundDiv(qty * price, ONE * CENT);
/** To the nearest, half away from zero. */
const roundDiv = (a: bigint, b: bigint): bigint => (a < 0n ? -((-2n * a + b) / (2n * b)) : (2n * a + b) / (2n * b));
const apart = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a);
const dayOf = (at: string): string => at.slice(0, 10);

/** Alpaca's highest fee for a coin. It is taken from the coins that were bought, and is listed later (docs/45-broker-spec.md). */
const COIN_FEE_BPS = 25n;
const feeOf = (qty: bigint): bigint => (qty * COIN_FEE_BPS + 9_999n) / 10_000n;

/**
 * `raw` is what the account holds, `extra` what it is short of. `sold` is what of that was
 * counted as sold for `soldCents`. `feeLeft` is the most that fees may still take from what was bought.
 */
interface Share { raw: bigint; extra: bigint; owedCents: bigint; sold: bigint; soldCents: bigint; feeLeft: bigint; price: bigint | null }
/** What happened to one name between two closes. */
interface Between { days: string[]; fills: LineFill[]; splits: LineSplit[]; events: LineEvent[] }
/**
 * How the account may have dealt with the splits: `carried`, on the day itself. `follows`: it catches up on what it was short of
 * just before the fills of that day (its place among the days; one past the last is after them all), or never when null.
 * `whole`: it then gets the shares also for what it had sold since the split, so those were never sold.
 */
interface Way { carried: boolean; follows: number | null; whole: boolean }
interface Told { raw: bigint; extra: bigint; owedCents: bigint; sold: bigint; soldCents: bigint; bought: bigint; cash: bigint; rows: Omit<Correction, 'date' | 'symbol'>[] }

/** The days one after another: what is held at a day's opening has its split and its dividend, and then its fills come. */
function goThrough(s: Share, { days, fills, splits, events }: Between, way: Way, close: string): Told {
  const t: Told = { raw: s.raw, extra: s.extra, owedCents: s.owedCents, sold: s.sold, soldCents: s.soldCents, bought: 0n, cash: 0n, rows: [] };
  const add = (kind: CorrectionKind, exDate: string | null, source: string, qty: bigint, more: bigint): void => { t.rows.push({ kind, exDate, source, qty, cents: more }); t.extra += qty; t.cash += more; };
  const times = (qty: bigint, x: LineSplit): bigint => roundDiv(qty * x.newRate, x.oldRate);
  const follow = (): void => {
    const again = way.whole ? t.sold : 0n;
    if (t.extra + again === 0n) return;
    t.raw += t.extra + again;
    add('split_followed', null, close, -t.extra, way.whole ? -t.soldCents : 0n);
    t.sold = t.soldCents = 0n;
  };
  for (const [k, day] of days.entries()) {
    for (const e of events.filter(x => x.exDate === day)) {
      const qty = t.raw + t.extra;
      if (qty === 0n) continue;
      if (e.perShare === null) { add('not_comparable', day, e.id, 0n, 0n); continue; }
      const owed = cents(qty, e.perShare);
      add('dividend', day, e.id, 0n, owed);
      t.owedCents += owed;
    }
    for (const x of splits.filter(y => y.exDate === day)) {
      // Carried out, only what was missing before it grows; otherwise all that the account did not add is missing now.
      const more = way.carried ? times(t.extra, x) - t.extra : times(t.raw + t.extra, x) - t.raw - t.extra;
      if (way.carried) t.raw = times(t.raw, x);
      if (more !== 0n) add('split', day, `${x.kind}:${x.exDate}`, more, 0n);
    }
    if (way.follows === k) follow();
    for (const f of fills.filter(x => dayOf(x.at) === day)) {
      // The account sells what it has. The shares it is short of go with them, in the same part and at the same price.
      if (f.side === 'sell' && t.extra !== 0n && t.raw > 0n) {
        const part = roundDiv(t.extra * f.qty, t.raw);
        add('sold', null, f.at, -part, cents(part, f.price));
        t.sold += part; t.soldCents += cents(part, f.price);
      }
      t.raw += f.side === 'buy' ? f.qty : -f.qty;
      if (f.side === 'buy') t.bought += f.qty;
    }
  }
  if (way.follows === days.length) follow();
  return t;
}

export function correctedLine(input: LineInput): Line {
  const points: Line['points'] = [], corrections: Correction[] = [];
  const shares = new Map<string, Share>();
  const of = (symbol: string): Share => { let s = shares.get(symbol); if (!s) shares.set(symbol, s = { raw: 0n, extra: 0n, owedCents: 0n, sold: 0n, soldCents: 0n, feeLeft: 0n, price: null }); return s; };
  if (input.splits.some(x => x.newRate <= 0n || x.oldRate <= 0n)) throw new RangeError('a split needs two rates above zero');
  let cash = 0n, before: LineClose | null = null;
  // The line at the last payment, as a fraction so that nothing is rounded twice, and what the account was worth then.
  let at = { over: 1n, under: 1n, worth: 1n };

  for (const close of input.closes) {
    if (before && close.date <= before.date) throw new RangeError('the closes are not in order');
    const held = new Map(close.positions.map(p => [p.symbol, p]));
    const mark = (symbol: string, kind: CorrectionKind, source: string, more = 0n): void => void corrections.push({ date: close.date, symbol, kind, exDate: null, source, qty: 0n, cents: more });
    const since = before, inside = (when: string): boolean => since !== null && when > since.at && when <= close.at; // a day alone stands at its midnight
    const payments = input.payments.filter(p => inside(p.at));
    if (since) {
      for (const symbol of [...new Set([...shares.keys(), ...held.keys(), ...input.fills.filter(f => inside(f.at)).map(f => f.symbol)])].sort()) {
        const s = of(symbol), due = (x: { symbol: string; exDate: string }): boolean => x.symbol === symbol && x.exDate > since.date && x.exDate <= close.date;
        const splits = input.splits.filter(due), events = input.events.filter(due), fills = input.fills.filter(f => f.symbol === symbol && inside(f.at)).sort((a, b) => (a.at < b.at ? -1 : 1));
        const days = [...new Set([...splits.map(x => x.exDate), ...events.map(x => x.exDate), ...fills.map(f => dayOf(f.at))])].sort();
        // What the account holds at the end tells what it did with the splits, and the list of splits says that there was one, never
        // the number alone. The way that ends nearest to it is taken, and the first of equals: that it did nothing, carried them out
        // or followed late. It explains the day when it ends there, or less than a share away, which may have been paid out in
        // cash. Otherwise, or when two that end alike are worth different things, the day is marked.
        const came = payments.reduce((sum, p) => (p.shares?.symbol === symbol ? sum + p.shares.qty : sum), 0n), now = held.get(symbol)?.qty ?? 0n;
        const places = splits.length || s.extra !== 0n || s.sold !== 0n ? [null, ...days.keys(), days.length] : [null];
        const ways: Way[] = [false, true].flatMap(whole => places.flatMap(follows => (whole && follows === null ? [] : splits.length ? [false, true] : [false]).map(carried => ({ carried, follows, whole }))));
        const told = ways.map(way => ({ ...way, t: goThrough(s, { days, fills, splits, events }, way, close.date) }));
        const gap = (t: Told): bigint => now - t.raw - came;
        const isFee = (t: Told): boolean => symbol.includes('/') && gap(t) < 0n && -gap(t) <= s.feeLeft + feeOf(t.bought);
        const off = (w: { t: Told }): bigint => apart(gap(w.t), 0n), right = told.filter(w => off(w) === 0n || (off(w) < ONE && (w.carried || w.t.rows.some(r => r.kind === 'split_followed'))));
        const among = right.length ? right : told, least = among.reduce((min, w) => (off(w) < min ? off(w) : min), off(among[0]!)), nearest = among.filter(w => off(w) === least), { t } = nearest[0]!;
        const alike = nearest.every(w => w.t.extra === t.extra && apart(w.t.cash, t.cash) <= 1n);
        corrections.push(...t.rows.map(row => ({ date: close.date, symbol, ...row })));
        if (!alike || (right.length === 0 && !isFee(t))) mark(symbol, 'not_explained', close.date);
        cash += t.cash;
        s.feeLeft = feeOf(t.bought); // it can be taken after this close, and not after the next one
        s.raw = now; s.extra = t.extra; s.owedCents = t.owedCents; s.sold = t.sold; s.soldCents = t.soldCents;
        for (const p of input.paid.filter(x => x.symbol === symbol && inside(x.at))) {
          const back = p.cents < s.owedCents ? p.cents : s.owedCents; // it is in the account's own figure now
          if (back > 0n) { corrections.push({ date: close.date, symbol, kind: 'dividend_paid', exDate: null, source: p.id, qty: 0n, cents: -back }); cash -= back; s.owedCents -= back; }
        }
      }
    } else for (const p of close.positions) of(p.symbol).raw = p.qty;

    let more = cash;
    for (const [symbol, s] of shares) {
      s.price = held.get(symbol)?.price ?? s.price;
      if (s.extra === 0n) continue;
      if (s.price === null) mark(symbol, 'not_explained', close.date); // never had a price: what is missing cannot be counted
      else more += cents(s.extra, s.price);
    }
    const worth = close.valueCents + more;

    let came = 0n;
    for (const p of payments) {
      const price = p.shares && (held.get(p.shares.symbol)?.price ?? shares.get(p.shares.symbol)?.price ?? null);
      const sum = p.cents ?? (p.shares && price ? cents(p.shares.qty, price) : 0n);
      // What may be something else is never a gain. A loss stays one: that is the careful side.
      if (!p.clear) mark(p.shares?.symbol ?? 'USD', 'not_explained', p.id);
      if (sum === 0n || (!p.clear && sum < 0n)) continue;
      came += sum;
      mark(p.shares?.symbol ?? 'USD', sum > 0n ? 'paid_in' : 'paid_out', p.id, -sum);
    }
    if (!since) at = { over: worth, under: 1n, worth };
    else if (came !== 0n) {
      // The day's return without the payment, on the line so far. From nothing there is no return.
      const without = worth - came;
      if (at.worth > 0n) at = { over: at.over * (without > 0n ? without : 0n), under: at.under * at.worth, worth };
      else at = { ...at, worth };
    }
    points.push({ date: close.date, valueCents: at.worth > 0n ? roundDiv(at.over * worth, at.under * at.worth) : roundDiv(at.over, at.under), rawCents: close.valueCents });
    before = close;
  }
  return { points, corrections };
}
