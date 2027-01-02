// Portfolio A and portfolio B, played on paper inside Pentad (docs/36-intelligence.md section 6). Both get the same names, prices, costs,
// limits, risk gate and start; only their calls differ. Nothing here is an order and nothing here can become one.
//
// The rules of a day are those of the code-only replay (../replay.ts): what was decided on an evening fills at the next session's open when that
// is within the order's limit, at the limit when a share trades through it that day, or not at all. A stop fills as it does there.
import { ONE } from '../decimal.ts';
import type { AssetClass } from '../indicators.ts';
import { applyDecisions, type ManagerDecision } from '../manager.ts';
import { precheck } from '../prechecks.ts';
import { reviewRisk } from '../risk.ts';
import type { TradingRules } from '../rules.ts';
import { maxDrawdownBps, sinceStartBps, valueCents } from '../scorecard.ts';
import { CENT, costCents, planBuy, roundPrice, sellQty, stopPrice, type PriceSteps, type Side } from '../sizing.ts';
import type { Signal } from '../technicals.ts';

export interface Terms { assetClass: AssetClass; qtyStep: bigint; priceSteps: PriceSteps; fractionable: boolean }
export interface Holding { symbol: string; qty: bigint; /** Price paid, before costs. */ paid: bigint; stop: bigint; since: string; /** The last price known, which values it. */ mark: bigint; /** The first session of it that is not played yet: no bar came, or its prices stood on another scale and no split was known. The next evening with a new session plays it. */ waits?: string }
export interface Order { symbol: string; side: Side; qty: bigint; /** A buy's: the most it pays. */ limit: bigint | null; why: string; /** The evening on which it was decided. One can wait for days. */ decidedOn: string }
/** A portfolio after an evening. The next evening begins from it. */
export interface Book { day: string; cashCents: bigint; valueCents: bigint; holdings: Holding[]; orders: Order[] }
export interface Trade { symbol: string; side: Side; qty: bigint; price: bigint; amountCents: bigint; costCents: bigint; why: string; decidedOn: string; filledOn: string }
/** As it is stored: the prices of a share are adjusted for every split that had come when they were fetched. */
export interface PlayBar { open: bigint; high: bigint; low: bigint; close: bigint; fetchedAt: string }
/** A split or a cash dividend with its first day without it. */
export type Change = { symbol: string; exDate: string } & ({ kind: 'split'; newRate: bigint; oldRate: bigint; /** Nobody knew of it on the evening before. */ late?: boolean } | { kind: 'dividend'; perShare: bigint });

/**
 * A bar at the prices of its own day: the splits that came after it are undone. Stops, limits and quantities are those of the day, and an evening that is
 * played late would otherwise hold them against a tenth of the price. From when a split is in the stored past: as run/history.ts takes it.
 */
export function asTraded<B extends PlayBar>(bar: B, symbol: string, day: string, changes: readonly Change[]): B {
  const undo = (price: bigint): bigint => changes.reduce((p, c) => (c.kind === 'split' && c.symbol === symbol && c.exDate > day && bar.fetchedAt >= `${c.exDate}T08:00:00.000Z` && c.newRate > 0n && c.oldRate > 0n ? (p * c.newRate) / c.oldRate : p), price);
  return { ...bar, open: undo(bar.open), high: undo(bar.high), low: undo(bar.low), close: undo(bar.close) };
}

/**
 * A price that no ordinary day makes of the last one: under 60% or over 160% of it. With a split that was listed nobody gets here. Without one it may be a
 * split that is listed a day late, as a provider can, so nothing is sold, bought or valued by it that evening (docs/36-intelligence.md section 6).
 */
const isOffScale = (price: bigint, last: bigint): boolean => price * 10n < last * 6n || price * 10n > last * 16n;

export const openBook = (day: string, cashCents: bigint): Book => ({ day, cashCents, valueCents: cashCents, holdings: [], orders: [] });
const fee = (cents: bigint, assetClass: AssetClass, r: TradingRules): bigint => (cents * r.costBps[assetClass] + 9_999n) / 10_000n;
const nextDay = (day: string): string => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
const bySymbol = (a: { symbol: string }, b: { symbol: string }): number => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0);

export interface Days {
  /** The evening this is played for. */ to: string;
  /** Days on which New York traded. */ sessions: ReadonlySet<string>;
  /** A share's bar of a session; a coin's of a UTC day, of which only the open is read for `to` itself, because that day still runs. */ bar: (symbol: string, day: string) => PlayBar | undefined;
  changes: readonly Change[]; terms: ReadonlyMap<string, Terms>;
  /** The last price known this evening. */ marks: ReadonlyMap<string, bigint>;
  /** Names that have left the list: no price of theirs comes in any more, so what is held of them ends at the last one known. */ left?: ReadonlySet<string>;
}

/** From the evening before to this one: splits and dividends, what was waiting, and the stops. */
export function settle(from: Book, d: Days, r: TradingRules): { book: Book; trades: Trade[]; notFilled: { symbol: string; day: string }[] } {
  if (d.to <= from.day) throw new RangeError('an evening can only follow an earlier one');
  let cash = from.cashCents;
  const held = new Map(from.holdings.map(h => [h.symbol, { ...h }])), waiting = new Map(from.orders.map(o => [o.symbol, { ...o }])), trades: Trade[] = [], notFilled: { symbol: string; day: string }[] = [];
  const termsOf = (symbol: string): Terms => { const t = d.terms.get(symbol); if (!t) throw new Error(`no trading terms for ${symbol}`); return t; };
  const isCoin = (symbol: string): boolean => termsOf(symbol).assetClass === 'crypto';
  const barOf = (symbol: string, day: string): PlayBar | undefined => { const b = d.bar(symbol, day); return b && asTraded(b, symbol, day, d.changes); };
  const sell = (symbol: string, qty: bigint, price: bigint, why: string, decidedOn: string, filledOn: string): void => {
    const h = held.get(symbol)!, sold = qty < h.qty ? qty : h.qty, amountCents = (sold * price) / (ONE * CENT), cost = fee(amountCents, termsOf(symbol).assetClass, r);
    cash += amountCents - cost;
    held.delete(symbol); waiting.delete(symbol); // a coin's crumb below its step is given up: no order can take it
    trades.push({ symbol, side: 'sell', qty: sold, price, amountCents, costCents: cost, why, decidedOn, filledOn });
  };
  const split = (c: Change & { kind: 'split' }): void => {
    if (c.newRate <= 0n || c.oldRate <= 0n) return;
    const h = held.get(c.symbol), o = waiting.get(c.symbol), more = (qty: bigint): bigint => (qty * c.newRate) / c.oldRate, less = (price: bigint): bigint => (price * c.oldRate) / c.newRate;
    if (h) Object.assign(h, { qty: more(h.qty), paid: less(h.paid), stop: less(h.stop), mark: less(h.mark) });
    if (o) Object.assign(o, { qty: more(o.qty), limit: o.limit === null ? null : less(o.limit) });
  };
  const stopLoss = (h: Holding, bar: PlayBar, day: string): void => { if (bar.low <= h.stop) sell(h.symbol, h.qty, h.since !== day && bar.open < h.stop ? bar.open : h.stop, 'Stop-loss', day, day); };
  // What came too late for the evening before: a split whose day is past, for what was held before that day, and then the sessions that waited.
  for (const c of d.changes) if (c.kind === 'split' && c.late && c.exDate <= from.day && (held.get(c.symbol)?.since ?? c.exDate) < c.exDate) split(c);
  // Only when New York has traded since: until then neither a bar that is late nor a split can be counted on to have come. What still has no bar waits on.
  if ([...d.sessions].some(day => day > from.day && day <= d.to)) for (const h of [...held.values()].sort(bySymbol)) {
    if (h.waits === undefined) continue;
    const days = [...d.sessions].filter(day => day >= h.waits! && day <= from.day).sort();
    for (const day of days) {
      const bar = barOf(h.symbol, day);
      if (!bar) { h.waits ??= day; continue; }
      delete h.waits; h.mark = bar.close;
      stopLoss(h, bar, day);
      if (!held.has(h.symbol)) break;
    }
  }
  /** Left alone for the rest of this evening. */
  const offScale = new Set<string>();
  /** The part of a coin's day after its open, which nobody knew that evening. A fall to the stop sells at 1% below it, the least that order allows. */
  const restOf = (day: string): void => {
    for (const { symbol, stop, qty } of [...held.values()].sort(bySymbol)) if (isCoin(symbol) && (barOf(symbol, day)?.low ?? stop + 1n) <= stop) sell(symbol, qty, roundPrice(stop * 99n, termsOf(symbol).priceSteps, 100n), 'Stop-loss', day, day);
  };
  restOf(from.day);
  for (let day = nextDay(from.day); day <= d.to; day = nextDay(day)) {
    for (const c of d.changes.filter(x => x.exDate === day)) {
      const h = held.get(c.symbol);
      if (c.kind === 'split') split(c);
      else if (h) cash += (h.qty * c.perShare) / (ONE * CENT);
    }
    for (const symbol of [...new Set([...held.keys(), ...waiting.keys()])].sort()) {
      const coin = isCoin(symbol), t = termsOf(symbol), bar = barOf(symbol, day), o = waiting.get(symbol);
      if (offScale.has(symbol) || (!coin && !d.sessions.has(day))) continue;
      const had = held.get(symbol);
      if (!coin && had) {
        const off = bar !== undefined && isOffScale(bar.open, had.mark);
        if (!bar || off) had.waits ??= day; else delete had.waits;
        if (off) { offScale.add(symbol); continue; }
      }
      if (o?.side === 'sell') { if (bar && held.has(symbol)) sell(symbol, o.qty, bar.open, o.why, o.decidedOn, day); continue; } // no trading in it today: the sale waits
      if (o) {
        waiting.delete(symbol);
        const limit = o.limit!, price = !bar || (!coin && bar.open * 10n < limit * 6n) ? null : bar.open <= limit ? bar.open : !coin && bar.low < limit ? limit : null;
        if (price === null) { notFilled.push({ symbol, day }); continue; }
        const amountCents = costCents(o.qty, price), cost = fee(amountCents, t.assetClass, r);
        cash -= amountCents + cost;
        held.set(symbol, { symbol, qty: o.qty, paid: price, stop: stopPrice(price, r.limits.stopLossBps, t.priceSteps), since: day, mark: price });
        trades.push({ symbol, side: 'buy', qty: o.qty, price, amountCents, costCents: cost, why: o.why, decidedOn: o.decidedOn, filledOn: day });
      }
      const h = held.get(symbol);
      if (!h || !bar) continue;
      if (coin) { if (bar.open <= h.stop) sell(symbol, h.qty, bar.open, 'Stop-loss', day, day); }
      else stopLoss(h, bar, day);
    }
    if (day < d.to) restOf(day);
  }
  for (const { symbol, qty, mark } of [...held.values()]) if (d.left?.has(symbol)) sell(symbol, qty, mark, 'It left the list of names', d.to, d.to);
  const holdings = [...held.values()].map(h => ({ ...h, mark: (h.waits === undefined ? d.marks.get(h.symbol) : undefined) ?? h.mark })).sort(bySymbol);
  return { book: { day: d.to, cashCents: cash, valueCents: cash + valueCents(holdings, new Map(holdings.map(h => [h.symbol, h.mark]))), holdings, orders: [...waiting.values()].sort(bySymbol) }, trades, notFilled };
}

export type Signals = Readonly<Record<'fundamentals' | 'sentiment' | 'technicals', Signal>>;
export interface Calls {
  /** What this portfolio's manager was shown, and whether it could be bought. */ list: readonly { symbol: string; eligible: boolean }[];
  /** Its validated decisions. */ decisions: readonly ManagerDecision[];
  /** The three checks as this portfolio has them, for what it holds. */ signals: ReadonlyMap<string, Signals>;
}
export interface Said { symbol: string; action: 'buy' | 'hold' | 'sell'; why: string; /** Why nothing came of it, or null. */ note: string | null }

/**
 * A holding that no manager was shown this evening: the evening's manager knows Pentad's account and not these two. One rule for both, from
 * the checks each of them has: sold when its trend has failed, as in the replay, or when two checks are against it.
 */
const isSoldByRule = (s: Signals | undefined): string | null =>
  (!s ? null : s.technicals === '-' ? 'Sold by rule: its trend has failed.' : Object.values(s).filter(x => x === '-').length >= 2 ? 'Sold by rule: two checks are against it.' : null);

/** What an evening's calls become: orders for the next session. Sizes, checks and the gate are the live ones. `before` is what the portfolio was worth the evening before. */
export function decide(book: Book, calls: Calls, d: Pick<Days, 'terms' | 'marks'>, before: bigint, r: TradingRules): { book: Book; said: Said[] } {
  const held = new Map(book.holdings.map(h => [h.symbol, h])), waiting = new Set(book.orders.map(o => o.symbol)), orders = [...book.orders], said: Said[] = [], bought: string[] = [];
  const shown = calls.list.map(c => ({ symbol: c.symbol, held: held.has(c.symbol), eligible: c.eligible && !waiting.has(c.symbol) })), unseen = book.holdings.filter(h => !calls.list.some(c => c.symbol === h.symbol));
  const got = applyDecisions(calls.decisions, shown, { ...r.sizing, maxNewTradesPerDay: r.limits.maxNewTradesPerDay }).calls, common = { portfolioValueCents: book.valueCents, previousCloseValueCents: before, netFlowsCents: 0n, buysStopped: false, brokerCanRestStop: true, killSwitchOn: false } as const;
  const pre = (symbol: string, t: Terms) => ({ stage: 'propose', assetClass: t.assetClass, inUniverse: true, tradable: true, fractionable: t.fractionable, priceFresh: d.marks.has(symbol), lastTradePrice: null, priceSteps: t.priceSteps, qtyStep: t.qtyStep, minOrderValueCents: r.sizing.minOrderValueCents[t.assetClass], paidPrice: null, hasOpenOrder: waiting.has(symbol), accountMode: 'paper', tradingMode: 'paper' }) as const;
  /** Null when it passed, or the first thing that stopped it. */
  const sell = (symbol: string, why: string): string | null => {
    const h = held.get(symbol)!, t = d.terms.get(symbol);
    if (!t) return 'Its trading terms are not known.';
    const qty = sellQty(h.qty, t.assetClass, t.qtyStep), checked = precheck({ ...pre(symbol, t), side: 'sell', limitPrice: null, qty, heldQty: h.qty, maxCostCents: null, sellValueCents: costCents(qty, h.mark), availableCashCents: null, priceFresh: true }, r.limitSanityBps);
    const gate = reviewRisk({ ...common, side: 'sell', proposalId: symbol, heldQty: h.qty, qty: null, limitPrice: null, referencePrice: null, stopPrice: null, priceSteps: null, approvedBuyIdsToday: bought }, r.limits);
    if (!checked.ok || !gate.ok) return checked.reasons[0] ?? gate.checks.find(c => !c.ok)?.text ?? 'Stopped by a check.';
    orders.push({ symbol, side: 'sell', qty, limit: null, why, decidedOn: book.day });
    return null;
  };
  const buy = (symbol: string, weightBps: bigint, why: string): string | null => {
    const t = d.terms.get(symbol), price = d.marks.get(symbol);
    if (!t || !price) return 'No fresh price.';
    let plan;
    try { plan = planBuy({ portfolioValueCents: book.valueCents, weightBps, referencePrice: price, limitBufferBps: r.sizing.limitBufferBps[t.assetClass], stopLossBps: r.limits.stopLossBps, qtyStep: t.qtyStep, priceSteps: t.priceSteps }); } catch { return 'The size of an order could not be worked out.'; }
    // The costs are set aside too, so that cash never goes below zero.
    const reserved = orders.reduce((n, o) => { if (o.side === 'sell') return n; const cost = costCents(o.qty, o.limit!); return n + cost + fee(cost, d.terms.get(o.symbol)!.assetClass, r); }, 0n);
    const checked = precheck({ ...pre(symbol, t), side: 'buy', limitPrice: plan.limitPrice, qty: plan.qty, heldQty: 0n, maxCostCents: plan.maxCostCents, sellValueCents: null, availableCashCents: book.cashCents - reserved - fee(plan.maxCostCents, t.assetClass, r) }, r.limitSanityBps);
    const gate = reviewRisk({ ...common, side: 'buy', proposalId: symbol, heldQty: 0n, qty: plan.qty, limitPrice: plan.limitPrice, referencePrice: price, stopPrice: plan.stopPrice, priceSteps: t.priceSteps, approvedBuyIdsToday: bought }, r.limits);
    if (!checked.ok || !gate.ok) return checked.reasons[0] ?? gate.checks.find(c => !c.ok)?.text ?? 'Stopped by a check.';
    orders.push({ symbol, side: 'buy', qty: plan.qty, limit: plan.limitPrice, why, decidedOn: book.day });
    bought.push(symbol);
    return null;
  };
  for (const c of got) {
    const note = c.forward ? (waiting.has(c.symbol) ? 'An order for it is waiting.' : c.action === 'sell' ? sell(c.symbol, c.reason) : buy(c.symbol, c.weightBps!, c.reason)) : c.action === 'hold' ? null : c.note;
    said.push({ symbol: c.symbol, action: c.action, why: c.reason, note });
  }
  for (const h of unseen) {
    const why = isSoldByRule(calls.signals.get(h.symbol));
    said.push({ symbol: h.symbol, action: why ? 'sell' : 'hold', why: why ?? 'Held. Its manager was not shown it this evening.', note: why ? (waiting.has(h.symbol) ? 'An order for it is waiting.' : sell(h.symbol, why)) : null });
  }
  return { book: { ...book, orders: orders.sort(bySymbol) }, said };
}

/** Sentiment for portfolio B, from the engine's overall reading. Null without a reading: the evening's own check then stands, as it does in A. */
export function engineSignal(overall: number | null, confidence: number | null, s: { plus_from: number; minus_from: number; min_confidence: number }): '+' | '=' | '-' | null {
  if (overall === null) return null;
  return overall >= s.plus_from && (confidence ?? 0) >= s.min_confidence ? '+' : overall <= s.minus_from ? '-' : '=';
}

export interface Measures { valueCents: bigint; returnBps: bigint; deepestFallBps: bigint; /** How far an ordinary day's result lies from the mean day. Null before 10 days. */ swingBps: bigint | null; trades: number; /** Of the trades that are closed, after costs. Null while none is. */ winnersPct: number | null }
/** After costs, which are in the values already. `values`: one an evening, oldest first, from the day both began. */
export function measuresOf(values: readonly bigint[], trades: readonly Pick<Trade, 'symbol' | 'side' | 'amountCents' | 'costCents' | 'filledOn'>[]): Measures | null {
  const first = values[0], last = values.at(-1);
  if (first === undefined || last === undefined || first <= 0n) return null;
  const days = values.slice(1).map((v, k) => Number(v - values[k]!) / Number(values[k]!)), mean = days.reduce((a, b) => a + b, 0) / Math.max(1, days.length);
  const swing = days.length < 10 ? null : BigInt(Math.round(10_000 * Math.sqrt(days.reduce((a, x) => a + (x - mean) ** 2, 0) / (days.length - 1))));
  const open = new Map<string, bigint>(), ended: bigint[] = [];
  for (const t of [...trades].sort((a, b) => (a.filledOn < b.filledOn ? -1 : a.filledOn > b.filledOn ? 1 : a.side === b.side ? 0 : a.side === 'buy' ? -1 : 1))) {
    if (t.side === 'buy') open.set(t.symbol, t.amountCents + t.costCents);
    else { const paid = open.get(t.symbol); if (paid !== undefined) ended.push(t.amountCents - t.costCents - paid); open.delete(t.symbol); }
  }
  return { valueCents: last, returnBps: sinceStartBps(last, first), deepestFallBps: maxDrawdownBps(values), swingBps: swing, trades: trades.length, winnersPct: ended.length ? Math.round(100 * ended.filter(x => x > 0n).length / ended.length) : null };
}
/** Where the two said something else about the same name on the same evening. What one was not shown reads "not on its list". */
export function differences(day: string, a: readonly Said[], b: readonly Said[]): { symbol: string; day: string; a: string; b: string; why: string }[] {
  const names = [...new Set([...a, ...b].map(s => s.symbol))].sort(), word = (s: Said | undefined): string => (s ? s.action : 'not on its list');
  return names.flatMap(symbol => { const x = a.find(s => s.symbol === symbol), y = b.find(s => s.symbol === symbol); return word(x) === word(y) || ![x, y].some(s => s && s.action !== 'hold') ? [] : [{ symbol, day, a: word(x), b: word(y), why: y?.why ?? x!.why }]; });
}

/** Rebuilds cash from the trades: an empty list means the books balance. Dividends are handed in, because no trade shows them. */
export function checkCash(start: bigint, trades: readonly Trade[], dividends: bigint, cash: bigint): string[] {
  const worked = trades.reduce((n, t) => n + (t.side === 'buy' ? -t.amountCents : t.amountCents) - t.costCents, start + dividends);
  return [...(worked === cash ? [] : [`cash is ${cash}, the trades give ${worked}`]), ...(cash < 0n ? ['cash is below zero'] : [])];
}
