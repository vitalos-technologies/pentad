// The code-only replay (docs/30-engine-spec.md section 9): Technicals, sizing, the pre-checks, the risk gate, stops and a
// fill model, day by day over history that is handed in. The AI agents are not replayed (ENG-082).
//
// Order of a day: orders placed on an earlier evening meet the day's bar; then the evening run decides, reading only the
// bars that were complete by then (a share's bar for the day, a coin's bar for the day before). What it decides can only
// fill on a later day. Backfilled rows were all fetched recently, so the filter is the session date, not `fetchedAt`.
//
// A coin's bar runs to midnight UTC, past the evening run, and does not say when its high and low came. So before the run
// a coin has only its open; the rest of its bar is applied after the run and is first known the next evening.
import { assess, rank, roseTooFast, type NameState } from './candidates.ts';
import type { AssetClass } from './indicators.ts';
import { precheck, type PrecheckInput } from './prechecks.ts';
import { reviewRisk, type RiskInput } from './risk.ts';
import type { TradingRules } from './rules.ts';
import { valueCents } from './scorecard.ts';
import { CENT, costCents, planBuy, roundPrice, stopPrice, type PriceSteps } from './sizing.ts';
import { ONE } from './decimal.ts';
import { DEFAULT_TECHNICALS_RULES, WEEK_CLOSES, technicals, type Signal } from './technicals.ts';

export interface ReplayBar { date: string; open: bigint; high: bigint; low: bigint; close: bigint }
export interface ReplayMember { symbol: string; assetClass: AssetClass; qtyStep: bigint; priceSteps: PriceSteps; /** Oldest first. */ bars: readonly ReplayBar[] }
export interface ReplayInput {
  members: readonly ReplayMember[];
  /** US trading days, oldest first. The last one ends the replay. */
  sessions: readonly string[];
  /** The first simulated session. Earlier bars are only history for the averages. */
  from: string;
  startingCashCents: bigint;
  minOrderValueCents: bigint;
  rules: TradingRules;
}

export interface ReplayTrade {
  date: string;
  symbol: string;
  side: 'buy' | 'sell';
  why: 'entry' | 'signal' | 'stop';
  qty: bigint;
  price: bigint;
  /** Paid for a buy, received for a sell, before the fee. */
  amountCents: bigint;
  /** The cost model: COST_MODEL_BPS a side. */
  feeCents: bigint;
  /** Happened after that evening's run, which did not know of it: a coin's stop. */
  afterRun?: true;
}
export interface ReplayDay { date: string; cashCents: bigint; valueCents: bigint; positions: { symbol: string; qty: bigint; mark: bigint }[]; /** The daily loss check stopped buys that evening. */ buysStopped: boolean }
export interface ReplayRun {
  /** One per simulated session, after its evening run. */
  days: ReplayDay[];
  trades: ReplayTrade[];
  /** Proposals stopped by a pre-check or the gate, with the checks that failed. */
  blocked: { date: string; symbol: string; side: 'buy' | 'sell'; checks: string[] }[];
  notFilled: { date: string; symbol: string }[];
  /** Coin stops the price fell straight through: a stop-limit then rests unsold below its limit. */
  stopsPassed: { date: string; symbol: string }[];
  /** Every coin buy with the price 24 hours after the one its limit was set from, for the check on the last trade. */
  coinSends: { date: string; symbol: string; limitPrice: bigint; lastTrade: bigint }[];
  /** Names the chase guard alone kept out that evening (ENG-042). */
  guarded: { date: string; symbol: string }[];
}

interface Evening { signal: Signal; aboveBps: bigint | null; roseTooFast: boolean | null; fresh: boolean }
/** Everything the evening runs may read, worked out once and shared by runs that differ only in their limits. */
export interface ReplayHistory {
  input: ReplayInput;
  days: { date: string; isSession: boolean; evening: Map<string, Evening>; /** Last complete close known that evening. */ marks: Map<string, bigint>; bars: Map<string, ReplayBar> }[];
}

const DAY_MS = 86_400_000;
const shift = (date: string, days: number): string => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

function checkDates(dates: readonly string[], what: string): void {
  dates.forEach((d, k) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || shift(d, 0) !== d) throw new RangeError(`${what}: not a date: ${d}`);
    if (k > 0 && d <= dates[k - 1]!) throw new RangeError(`${what}: out of order at ${d}`);
  });
}

export function prepareReplay(input: ReplayInput): ReplayHistory {
  const { members, sessions, from, rules } = input;
  checkDates(sessions, 'sessions');
  if (!sessions.includes(from)) throw new RangeError('the first simulated day must be a session');
  if (new Set(members.map(m => m.symbol)).size !== members.length) throw new RangeError('a symbol appears twice');
  for (const m of members) {
    checkDates(m.bars.map(b => b.date), m.symbol);
    for (const b of m.bars) {
      if (b.low <= 0n || b.low > b.open || b.low > b.close || b.high < b.open || b.high < b.close) throw new RangeError(`${m.symbol}: impossible bar on ${b.date}`);
    }
  }
  const isSession = new Set(sessions);
  const next = members.map(() => 0); // how many of each member's bars are complete
  const days: ReplayHistory['days'] = [];
  for (let date = from; date <= sessions.at(-1)!; date = shift(date, 1)) {
    const day = { date, isSession: isSession.has(date), evening: new Map<string, Evening>(), marks: new Map<string, bigint>(), bars: new Map<string, ReplayBar>() };
    members.forEach((m, k) => {
      const complete = m.assetClass === 'crypto' ? shift(date, -1) : date;
      while (next[k]! < m.bars.length && m.bars[next[k]!]!.date <= complete) next[k]!++;
      const seen = next[k]!;
      const last = m.bars[seen - 1];
      if (last) day.marks.set(m.symbol, last.close);
      const today = m.assetClass === 'crypto' ? m.bars[seen] : last;
      if (today?.date === date) day.bars.set(m.symbol, today); // read only to fill what was already resting
      if (m.assetClass !== 'crypto' && !day.isSession) return; // a closed day's run covers coins only (ARC-004)
      const week = WEEK_CLOSES[m.assetClass];
      const need = Math.max(DEFAULT_TECHNICALS_RULES.window + DEFAULT_TECHNICALS_RULES.risingWeeks * week, rules.chaseGuard.sessions + 1);
      const closes = m.bars.slice(Math.max(0, seen - need), seen).map(b => b.close);
      const t = technicals(closes, week);
      day.evening.set(m.symbol, {
        signal: t.signal, aboveBps: t.aboveBps ?? null, fresh: last?.date === complete,
        roseTooFast: roseTooFast(closes, rules.chaseGuard.limitBps[m.assetClass], rules.chaseGuard.sessions),
      });
    });
    days.push(day);
  }
  return { input, days };
}

/** Limits a comparison may vary. They change the replay only, never the settings. */
export interface ReplayLimits {
  stopLossBps?: bigint;
  dailyLossLimitBps?: bigint;
  /** US sessions before a name sold by its stop can be bought again. The live rules have no such wait: 0. */
  stopWaitSessions?: number;
}

interface Position { qty: bigint; stop: bigint; /** A coin's stop-limit: the least it sells at, 1% below its stop (docs/45-broker-spec.md). */ stopLimit: bigint; /** Fallen through, and resting at `stopLimit`. */ passed: boolean; /** Price paid, used as the mark until a later close is known. */ paid: bigint; since: string }
type Order = { side: 'sell'; qty: bigint } | { side: 'buy'; qty: bigint; limit: bigint; reservedCents: bigint };

export function runReplay(history: ReplayHistory, vary: ReplayLimits = {}): ReplayRun {
  const { members, rules, startingCashCents, minOrderValueCents } = history.input;
  const { stopWaitSessions = 0, ...varied } = vary;
  const limits = { ...rules.limits, ...varied };
  const ordered = [...members].sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
  const bySymbol = new Map(members.map(m => [m.symbol, m]));
  const fee = (cents: bigint, assetClass: AssetClass): bigint => (cents * rules.costBps[assetClass] + 9_999n) / 10_000n;

  const run: ReplayRun = { days: [], trades: [], blocked: [], notFilled: [], guarded: [], coinSends: [], stopsPassed: [] };
  const positions = new Map<string, Position>();
  const orders = new Map<string, Order>();
  const stoppedAt = new Map<string, number>(); // the count of sessions when a name was last sold by its stop
  let sessions = 0;
  let cash = startingCashCents;
  let previousClose = startingCashCents;

  const sell = (date: string, m: ReplayMember, price: bigint, why: 'signal' | 'stop', afterRun = false): void => {
    const { qty } = positions.get(m.symbol)!;
    const amountCents = (qty * price) / (ONE * CENT); // rounded down: never more than the sale brings
    const feeCents = fee(amountCents, m.assetClass);
    cash += amountCents - feeCents;
    positions.delete(m.symbol);
    if (why === 'stop') stoppedAt.set(m.symbol, sessions);
    run.trades.push({ date, symbol: m.symbol, side: 'sell', why, qty, price, amountCents, feeCents, ...(afterRun ? { afterRun } : {}) });
  };

  const lastDate = history.days.at(-1)!.date;
  for (const day of history.days) {
    const { date } = day;
    if (day.isSession) sessions++;
    // 1. What was already resting meets the day: a share its whole bar, a coin only its open.
    for (const m of ordered) {
      const isCoin = m.assetClass === 'crypto';
      if (!isCoin && !day.isSession) continue;
      const bar = day.bars.get(m.symbol);
      const order = orders.get(m.symbol);
      if (order?.side === 'sell') {
        if (!bar) continue; // no trading in this name today: the sale waits
        orders.delete(m.symbol);
        sell(date, m, bar.open, 'signal');
        continue;
      }
      if (order) {
        if (isCoin && bar) run.coinSends.push({ date, symbol: m.symbol, limitPrice: order.limit, lastTrade: bar.open });
        orders.delete(m.symbol); // one session for shares; until the next evening run for coins
        // At the open when that is within the limit; else, for a share, only if the price traded through the limit, not just
        // to it. A coin's low may have come after the run that cancels the order (BRK-015), so it does not count.
        const price = !bar ? null : bar.open <= order.limit ? bar.open : !isCoin && bar.low < order.limit ? order.limit : null;
        if (price === null) {
          run.notFilled.push({ date, symbol: m.symbol });
          continue;
        }
        const amountCents = costCents(order.qty, price);
        const feeCents = fee(amountCents, m.assetClass);
        cash -= amountCents + feeCents;
        const stop = stopPrice(price, limits.stopLossBps, m.priceSteps);
        positions.set(m.symbol, { qty: order.qty, stop, stopLimit: roundPrice(stop * 99n, m.priceSteps, 100n), passed: false, paid: price, since: date });
        run.trades.push({ date, symbol: m.symbol, side: 'buy', why: 'entry', qty: order.qty, price, amountCents, feeCents });
      }
      const held = positions.get(m.symbol);
      if (!held || !bar) continue;
      if (isCoin) {
        if (!held.passed && bar.open > held.stop) continue;
        if (bar.open >= held.stopLimit) sell(date, m, bar.open, 'stop');
        else if (!held.passed) {
          held.passed = true;
          run.stopsPassed.push({ date, symbol: m.symbol });
        }
        continue;
      }
      // The day's low comes after an open or a fall to the limit, so the stop of a buy filled today can fire today.
      if (bar.low <= held.stop) sell(date, m, held.since !== date && bar.open < held.stop ? bar.open : held.stop, 'stop');
    }

    // 2. What everything is worth this evening.
    const markOf = (symbol: string, p: Position): bigint => (p.since === date && bySymbol.get(symbol)!.assetClass === 'crypto' ? p.paid : day.marks.get(symbol)!);
    const lines = [...positions].map(([symbol, p]) => ({ symbol, qty: p.qty, mark: markOf(symbol, p) })).sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
    const marks = new Map(lines.map(l => [l.symbol, l.mark]));
    const portfolioValueCents = cash + valueCents(lines, marks);

    // 3. The evening run.
    const common = { portfolioValueCents, previousCloseValueCents: previousClose, netFlowsCents: 0n, buysStopped: false, brokerCanRestStop: true, killSwitchOn: false } as const;
    // Asked of the gate itself, so that this can never differ from what the gate does. A loss is seen only here, at the
    // evening run, which is also what ends the stop of the day before: so `buysStopped` has nothing to add.
    const probe = reviewRisk({ ...common, side: 'buy', proposalId: 'probe', heldValueCents: 0n, qty: ONE, limitPrice: ONE, referencePrice: null, stopPrice: null, priceSteps: null, approvedBuyIdsToday: [] }, limits);
    const buysStopped = !probe.checks.find(c => c.key === 'daily_loss')!.ok;
    if (buysStopped) {
      for (const [symbol, order] of orders) {
        if (order.side !== 'buy') continue;
        orders.delete(symbol); // every open buy is cancelled (RSK-025)
        run.notFilled.push({ date, symbol });
      }
    }
    const proposed: string[] = [];
    const propose = (m: ReplayMember, risk: Pick<RiskInput, 'side' | 'heldValueCents' | 'qty' | 'limitPrice' | 'referencePrice' | 'stopPrice' | 'priceSteps'>, pre: Pick<PrecheckInput, 'qty' | 'heldQty' | 'maxCostCents' | 'sellValueCents' | 'availableCashCents'>, order: Order): void => {
      const checked = precheck({
        stage: 'propose', side: risk.side, assetClass: m.assetClass, inUniverse: true, tradable: true, fractionable: true, priceFresh: day.evening.get(m.symbol)!.fresh,
        limitPrice: risk.limitPrice, lastTradePrice: null, priceSteps: m.priceSteps, qtyStep: m.qtyStep, minOrderValueCents, hasOpenOrder: orders.has(m.symbol),
        accountMode: 'paper', tradingMode: 'paper', ...pre,
      }, rules.limitSanityBps);
      const gate = reviewRisk({ ...common, ...risk, proposalId: `${date}:${m.symbol}`, approvedBuyIdsToday: proposed }, limits);
      const failed = [...checked.checks, ...gate.checks].filter(c => !c.ok).map(c => c.key);
      if (failed.length > 0) {
        run.blocked.push({ date, symbol: m.symbol, side: risk.side, checks: failed });
        return;
      }
      orders.set(m.symbol, order);
      if (risk.side === 'buy') proposed.push(`${date}:${m.symbol}`);
    };

    // A held name whose trend has failed is sold, whole.
    for (const { symbol, qty, mark } of lines) {
      if (day.evening.get(symbol)?.signal !== '-' || orders.has(symbol)) continue;
      const heldValueCents = valueCents([{ symbol, qty }], marks);
      propose(bySymbol.get(symbol)!, { side: 'sell', heldValueCents, qty, limitPrice: null, referencePrice: null, stopPrice: null, priceSteps: null },
        { qty, heldQty: qty, maxCostCents: null, sellValueCents: (qty * mark) / (ONE * CENT), availableCashCents: null }, { side: 'sell', qty });
    }

    // Names in a rising trend, strongest first. Only one of the three checks exists here, so one plus is enough; every
    // other condition of eligibility is the live one.
    const candidates = ordered.filter(m => day.evening.has(m.symbol)).map(m => {
      const e = day.evening.get(m.symbol)!;
      const state: NameState = {
        symbol: m.symbol, signals: { fundamentals: '=', sentiment: '=', technicals: e.signal }, fundamentalsScore: null, bullishPct: null, aboveBps: e.aboveBps,
        roseTooFast: e.roseTooFast, priceFresh: e.fresh, tradable: true, held: positions.has(m.symbol), hasOpenOrder: orders.has(m.symbol), pinned: false,
      };
      const codeOnly = { ...rules.candidates, minPluses: 1 };
      if (e.roseTooFast === true && assess({ ...state, roseTooFast: false }, codeOnly).eligible) run.guarded.push({ date, symbol: m.symbol });
      return assess(state, codeOnly);
    });
    const waiting = (symbol: string): boolean => sessions - (stoppedAt.get(symbol) ?? -Infinity) < stopWaitSessions;
    for (const { symbol } of rank(candidates).filter(c => c.eligible && !waiting(c.symbol)).slice(0, limits.maxNewTradesPerDay)) {
      const m = bySymbol.get(symbol)!;
      const reference = day.marks.get(symbol)!;
      if (2n * reference * (10_000n + rules.sizing.limitBufferBps[m.assetClass]) < 10_000n * m.priceSteps.low) {
        run.blocked.push({ date, symbol, side: 'buy', checks: ['price_step'] }); // so cheap that its limit would round to nothing
        continue;
      }
      const plan = planBuy({
        portfolioValueCents, weightBps: rules.sizing.defaultWeightBps, referencePrice: reference, limitBufferBps: rules.sizing.limitBufferBps[m.assetClass],
        stopLossBps: limits.stopLossBps, qtyStep: m.qtyStep, priceSteps: m.priceSteps,
      });
      const reserved = [...orders.values()].reduce((sum, o) => (o.side === 'buy' ? sum + o.reservedCents : sum), 0n);
      const reservedCents = plan.maxCostCents + fee(plan.maxCostCents, m.assetClass);
      propose(m, { side: 'buy', heldValueCents: 0n, qty: plan.qty, limitPrice: plan.limitPrice, referencePrice: reference, stopPrice: plan.stopPrice, priceSteps: m.priceSteps },
        // The fee is set aside too, so that cash can never go below zero.
        { qty: plan.qty, heldQty: 0n, maxCostCents: plan.maxCostCents, sellValueCents: null, availableCashCents: cash - reserved - (reservedCents - plan.maxCostCents) },
        { side: 'buy', qty: plan.qty, limit: plan.limitPrice, reservedCents });
    }

    if (day.isSession) {
      run.days.push({ date, cashCents: cash, valueCents: portfolioValueCents, positions: lines, buysStopped });
      previousClose = portfolioValueCents;
    }

    // 4. The rest of a coin's bar, which that run could not know. A fall to the stop sells at the stop's limit, the worst
    // the order allows; a stop already fallen through sells there only if the price trades back above it.
    if (date === lastDate) break;
    for (const m of ordered) {
      const held = m.assetClass === 'crypto' ? positions.get(m.symbol) : undefined;
      const bar = day.bars.get(m.symbol);
      if (!held || !bar || !(held.passed ? bar.high > held.stopLimit : bar.low <= held.stop)) continue;
      orders.delete(m.symbol); // a sale ordered that evening has nothing left to sell
      sell(date, m, held.stopLimit, 'stop', true);
    }
  }
  return run;
}

/**
 * Rebuild cash and holdings from the trades alone and compare them with every day of the run. Returns one line for each
 * difference; an empty list means the books balance (gates/phase-2.yaml).
 */
export function checkBooks(run: ReplayRun, startingCashCents: bigint): string[] {
  const problems: string[] = [];
  /** Whether a trade was made by the time of a day's evening run. */
  const before = (t: ReplayTrade, date: string): boolean => t.date < date || (t.date === date && !t.afterRun);
  const held = new Map<string, bigint>();
  let cash = startingCashCents;
  let next = 0;
  for (const day of run.days) {
    for (; next < run.trades.length && before(run.trades[next]!, day.date); next++) {
      const t = run.trades[next]!;
      const buy = t.side === 'buy';
      cash += (buy ? -t.amountCents : t.amountCents) - t.feeCents;
      const qty = (held.get(t.symbol) ?? 0n) + (buy ? t.qty : -t.qty);
      if (qty === 0n) held.delete(t.symbol);
      else held.set(t.symbol, qty);
      if (qty < 0n) problems.push(`${t.date}: ${t.symbol} sold more than was held`);
    }
    if (cash !== day.cashCents) problems.push(`${day.date}: cash is ${day.cashCents}, the trades give ${cash}`);
    if (cash < 0n) problems.push(`${day.date}: cash is below zero`);
    const same = day.positions.length === held.size && day.positions.every(p => held.get(p.symbol) === p.qty);
    if (!same) problems.push(`${day.date}: holdings differ from the trades`);
    const worth = cash + valueCents(day.positions, new Map(day.positions.map(p => [p.symbol, p.mark])));
    if (worth !== day.valueCents) problems.push(`${day.date}: value is ${day.valueCents}, cash and positions give ${worth}`);
  }
  if (next < run.trades.length) problems.push('trades after the last day');
  return problems;
}
