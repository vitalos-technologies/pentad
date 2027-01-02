// Screens 05, 06, 09, 10 and 11 from the mockup's sample data. The mockup researches and charts NOVA only: the other
// names borrow the shape of its lines, and say that the sample has no research for them.
import charts from './fixtures/charts.json' with { type: 'json' };
import demo from './fixtures/demo.json' with { type: 'json' };
import type { Alert, AlertCentre, AlertSaved, Alerts, Asset, Bars, ChartRange, Discover, DiscoverName, Movers, Period, SavedLists, Ticket, Verdict, Watchlist } from './schemas/index.ts';
import { demoArticles } from './demo-articles.ts';
import { WATCHLIST_MOST } from './schemas/markets.ts';
import { behindTheFive } from './watched.ts';
import { assetOf, bps, callOf, cents, envelope, named, weekdays, type Mode } from './demo-common.ts';
import { demoInner } from './demo-lines.ts';

const SYMBOLS = Object.keys(demo.assets);
const known = (symbol: string): boolean => SYMBOLS.includes(symbol);
const held = new Set(demo.portfolio.holdings.map(h => h.symbol));
const pins = demo.watchlist.items;
const pinned = new Set(pins.map(p => p.symbol));
const quote = (symbol: string): { price: string; change_bps: number } => ({ price: assetOf(symbol).price.toFixed(2), change_bps: bps(assetOf(symbol).change_pct) });
/** NOVA's figure at this symbol's price: the same shape, another scale. */
const scaled = (symbol: string, v: string | number): string => (Number(v) * (assetOf(symbol).price / demo.assets.NOVA.price)).toFixed(2);

const LABELS = { '+': ['positive', 'Positive'], '=': ['neutral', 'Neutral'], '-': ['negative', 'Negative'] } as const;
function verdict(symbol: string, check: 'fundamentals' | 'sentiment' | 'technicals', key: 'F' | 'S' | 'T'): Verdict {
  if (symbol === 'NOVA') {
    const { label, text } = demo.research.NOVA[check];
    return { state: 'positive', label, text, bullish_bps: check === 'sentiment' ? bps(demo.research.NOVA.sentiment.bullish_pct) : null, unchanged_since: null };
  }
  const signal = pins.find(p => p.symbol === symbol)?.signals[key] as keyof typeof LABELS | undefined;
  if (!signal) return { state: 'none', label: 'No verdict', text: 'No research in the sample.', bullish_bps: null, unchanged_since: null };
  const [state, label] = LABELS[signal];
  return { state, label, text: 'The sample gives the reasons for NOVA only.', bullish_bps: null, unchanged_since: null };
}

const hoursAgo = (h: number): string => new Date(Date.parse(demo.meta.as_of) - h * 3_600_000).toISOString();
function dayFigures(symbol: string): Asset['day'] {
  const candles = charts.candles_NOVA, last = candles.at(-1)!, highs = candles.map(c => Number(c.h)), lows = candles.map(c => Number(c.l));
  return {
    on: demo.meta.as_of.slice(0, 10), open: scaled(symbol, last.o), high: scaled(symbol, last.h), low: scaled(symbol, last.l), volume: last.v, before: scaled(symbol, candles.at(-2)!.c),
    year_high: scaled(symbol, Math.max(...highs)), year_low: scaled(symbol, Math.min(...lows)),
  };
}
function holding(symbol: string): Asset['holding'] {
  const h = demo.portfolio.holdings.find(x => x.symbol === symbol);
  return h ? { at: null, qty: String(h.qty), value_cents: cents(h.value), return_cents: cents(h.return_abs), return_bps: bps(h.return_pct) } : null;
}

/** Screen 09, or null for a name that is not in the sample. */
export function demoAsset(mode: Mode, symbol: string): Asset | null {
  if (!known(symbol)) return null;
  const pin = pins.find(p => p.symbol === symbol);
  const p = demo.proposals.find(x => x.symbol === symbol && x.status === 'awaiting_approval');
  const { agree } = demo.research.NOVA;
  return {
    ...envelope(mode), credit: null, ...named(symbol), name: assetOf(symbol).name, ...quote(symbol), priced_on: envelope(mode).as_of.slice(0, 10), priced_at: null,
    day: dayFigures(symbol), holding: holding(symbol),
    news: [...demoArticles().filter(a => a.names.includes(symbol)).map(a => ({ id: a.id, headline: a.title, published_at: a.published_at, source: a.source, url: null, page: a.path })), ...[demo.news.feature, ...demo.news.latest].filter(n => n.symbol === symbol).map((n, k) => ({ id: `news_${symbol}_${k}`, headline: n.headline, published_at: hoursAgo(k * 5 + 2), source: null, url: null, page: null }))].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)),
    pinned: pinned.has(symbol), call: pin ? callOf(pin.call) : null,
    series: { days: weekdays(charts.asset_NOVA.length, envelope(mode).as_of), prices: charts.asset_NOVA.map(v => scaled(symbol, v)), average: charts.asset_NOVA_average.map(v => scaled(symbol, v)) },
    research: { fundamentals: verdict(symbol, 'fundamentals', 'F'), sentiment: verdict(symbol, 'sentiment', 'S'), technicals: verdict(symbol, 'technicals', 'T') },
    agree: symbol === 'NOVA' ? agree : pin ? { count: Object.values(pin.signals).filter(s => s === (pin.call === 'Buy' ? '+' : pin.call === 'Sell' ? '-' : '=')).length, of: 3 } : { count: 0, of: 0 },
    against: null, proposal: p ? { side: p.side as 'buy', weight_bps: bps(p.weight_pct) } : null, waiting: null,
  };
}

/** Screen 64. The rules of `config/trading.json`: at most 0.35% over the last price, the stop-loss 8% under it. */
export function demoTicket(mode: Mode, symbol: string): Ticket | null {
  if (!known(symbol)) return null;
  const { price, unit, name } = assetOf(symbol), h = holding(symbol), at = (share: number): string => { const v = price * share; return v >= 100 ? (Math.round(v * 10) / 10).toFixed(2) : v.toFixed(2); };
  return {
    ...envelope(mode), ...named(symbol), name, ...quote(symbol), priced_on: envelope(mode).as_of.slice(0, 10), priced_at: null, unit: unit as 'shares', qty_step: '0.001', limit_price: at(1.0035), stop_price: at(0.92),
    value_cents: cents(demo.portfolio.value), cash_cents: cents(demo.portfolio.cash), held_qty: h?.qty ?? null, held_cents: h?.value_cents ?? null, max_position_bps: 1000, why_not: null,
  };
}

/** Where the mockup's four date labels sit, as candle numbers; the candles between them share the days out. */
const DATED: readonly (readonly [candle: number, day: string])[] = [[5, '2026-11-16'], [17, '2026-11-30'], [27, '2026-12-14'], [38, '2026-12-28']];
const dayOf = (k: number): string => {
  const next = DATED.findIndex(([n]) => n >= k);
  const i = next === -1 ? DATED.length - 1 : Math.max(1, next); // past the last label, the last stretch goes on
  const [[a, from], [b, to]] = [DATED[i - 1]!, DATED[i]!];
  const start = Date.parse(`${from}T12:00:00Z`);
  return new Date(start + ((Date.parse(`${to}T12:00:00Z`) - start) * (k - a)) / (b - a)).toISOString();
};
/** The mockup draws 3M only: a shorter range is its end, a longer one is the same candles. A day and a week have finer bars of their own. */
const CANDLES: Record<ChartRange, number> = { '1D': 0, '1W': 0, '1M': 22, '3M': 44, '1Y': 44, All: 44 };

/** Screen 10. */
export function demoBars(mode: Mode, symbol: string, range: ChartRange): Bars | null {
  if (!known(symbol)) return null;
  const from = charts.candles_NOVA.length - CANDLES[range], inner = range === '1D' || range === '1W' ? demoInner(symbol, range) : null;
  const { above_200d_pct: above, rising_weeks: weeks, pass } = demo.research.NOVA.technicals;
  return {
    ...envelope(mode), ...named(symbol), name: assetOf(symbol).name, ...quote(symbol), priced_on: envelope(mode).as_of.slice(0, 10), priced_at: null, range, step: inner?.step ?? null, session: inner?.session ?? null,
    bars: inner?.bars ?? charts.candles_NOVA.map((c, k) => ({ at: dayOf(k), open: scaled(symbol, c.o), high: scaled(symbol, c.h), low: scaled(symbol, c.l), close: scaled(symbol, c.c), volume: c.v })).slice(from),
    average: (inner?.bars ?? charts.candles_NOVA_average.slice(from)).map(v => (typeof v === 'string' ? scaled(symbol, v) : null)),
    trend: symbol === 'NOVA' ? { result: pass ? 'pass' : 'fail', above_bps: bps(above), rising_weeks: weeks } : null,
  };
}

const SPARKS: Record<string, string[]> = { LUMA: charts.spark_LUMA, KITE: charts.spark_KITE, NOVA: charts.spark_NOVA, VOLT: charts.spark_VOLT, ORBT: charts.spark_ORBT };
export const SECTORS: Record<string, string> = { NOVA: 'Cloud', MERI: 'Cloud', LUMA: 'Cloud', KITE: 'Energy', VOLT: 'Energy', HELX: 'Health care' };
/** The mockup says of none that it is from abroad. One is, so that there is something to choose. */
const GLOBAL = new Set(['HELX']);
/** The mockup shows Today. A longer period moves further, on the same lines. */
const FURTHER: Record<Period, number> = { today: 1, week: 1.6, month: 3.1 };

/** Screen 05. */
export function demoDiscover(mode: Mode, period: Period): Discover {
  const change = (symbol: string): number => Math.round(bps(assetOf(symbol).change_pct) * FURTHER[period]);
  return {
    ...envelope(mode), period, most: WATCHLIST_MOST,
    sectors: demo.discover.sectors.map(s => ({ name: s.name, change_bps: Math.round((s.direction === 'up' ? 230 : -205) * FURTHER[period]), trend: s.name === 'Cloud' ? charts.spark_Cloud : charts.spark_Energy })),
    names: SYMBOLS.map((symbol): DiscoverName => {
      const { name, class: kind } = assetOf(symbol);
      const pin = pins.find(p => p.symbol === symbol);
      return {
        ...named(symbol), name, price: quote(symbol).price, change_bps: change(symbol), priced_on: envelope(mode).as_of.slice(0, 10), priced_at: null, group: kind === 'crypto' ? 'crypto' : GLOBAL.has(symbol) ? 'global' : 'us', sector: SECTORS[symbol] ?? null,
        trend: SPARKS[symbol] ?? (change(symbol) > 0 ? charts.spark_NOVA : charts.spark_KITE), call: pin ? callOf(pin.call) : null, held: held.has(symbol), pinned: pinned.has(symbol),
      };
    }),
    movers: demo.discover.movers.map(m => m.symbol), ranked_by: 'market_value', credit: null, // no provider's figure is in the sample
  };
}

/** Screen 29: the names of Discover, between two closes. */
export function demoMovers(mode: Mode, period: Period): Movers {
  const { names } = demoDiscover(mode, period), to = demo.meta.as_of.slice(0, 10), from = { today: '2026-12-24', week: '2026-12-21', month: '2026-11-27' }[period];
  const part = (coins: boolean): Movers['shares'] => ({
    from: coins && period === 'today' ? '2026-12-27' : from, to, left_out: 0,
    names: names.filter(n => (n.group === 'crypto') === coins).sort((a, b) => b.change_bps - a.change_bps).map(({ symbol, sub, logo, name, price, change_bps, held: has, pinned: isPinned }) => ({ symbol, sub, logo, name, price, change_bps, held: has, pinned: isPinned })),
  });
  return { ...envelope(mode), period, shares: part(false), coins: part(true), credit: null };
}

const pin = (symbol: string): Watchlist['items'][number] => ({ ...named(symbol), held: held.has(symbol) });
/** Screen 06. */
export const demoWatchlist = (mode: Mode, add?: string): Watchlist => ({
  ...envelope(mode), slots: demo.watchlist.slots, most: WATCHLIST_MOST, run_time: demo.meta.run_time_uk, items: pins.map(p => pin(p.symbol)), more: [],
  adding: add && known(add) && !pinned.has(add) ? pin(add) : null,
});
/** What saving would give, or null when a name is not in the universe or there are too many. */
export const demoSaveWatchlist = (mode: Mode, symbols: readonly string[], more: readonly string[] = behindTheFive({ five: pins.map(p => p.symbol), more: [] }, symbols, WATCHLIST_MOST).more): Watchlist | null =>
  (symbols.length <= demo.watchlist.slots && symbols.length + more.length <= WATCHLIST_MOST && [...symbols, ...more].every(known) ? { ...demoWatchlist(mode), items: symbols.map(pin), more: more.map(pin) } : null);
/** Whether the star of one name would be taken. */
export const demoStar = (symbol: string, on: boolean): boolean => !on || known(symbol);

/** Screen 11. */
export function demoAlerts(mode: Mode, symbol: string): Alerts | null {
  if (!known(symbol)) return null;
  const d = demo.alert_draft;
  const { price } = quote(symbol);
  return {
    ...envelope(mode), ...named(symbol), name: assetOf(symbol).name, covered: true, alerts: [],
    form: {
      price, priced_on: envelope(mode).as_of.slice(0, 10), priced_at: null, price_step: Number(price) >= 100 ? '0.10' : '0.01', series: charts.alert_NOVA.map(v => scaled(symbol, v)),
      suggested: { direction: 'above', target: scaled(symbol, d.target), frequency: 'once', push: d.push },
    },
  };
}
/** Screen 41. The mockups show no list of alerts, so the sample has one of each kind. */
export function demoAlertCentre(mode: Mode): AlertCentre {
  const one = (id: string, symbol: string, over: Partial<AlertCentre['alerts'][number]>): AlertCentre['alerts'][number] => {
    const { price } = quote(symbol);
    return { id, symbol, logo: named(symbol).logo, name: assetOf(symbol).name, covered: true, direction: 'above', target: scaled(symbol, demo.alert_draft.target), frequency: 'daily', push: true, state: 'waiting', last_fired_at: null, last_price: price, last_price_at: demo.meta.as_of, created_at: '2026-12-21T10:00:00Z', ...over };
  };
  return { ...envelope(mode), most: 50, alerts: [one('demo-alert-1', 'NOVA', {}), one('demo-alert-2', 'KITE', { direction: 'below', target: '24.00', state: 'past', last_fired_at: '2026-12-28T15:10:00Z' }), one('demo-alert-3', 'MERI', { target: '195.00', frequency: 'once', state: 'went_off', last_fired_at: '2026-12-28T16:40:00Z' })] };
}
export const demoSaveAlert = (mode: Mode, alert: Omit<Alert, 'id'>): AlertSaved | null => (known(alert.symbol) ? { ...envelope(mode), alert: { id: 'demo-alert', ...alert } } : null);

/** Screen 28. The mockup has no saved lists, so the sample's two are made of its own names. */
export const demoSavedLists = (mode: Mode): SavedLists => ({
  ...envelope(mode), most: 20, slots: demo.watchlist.slots, pinned: pins.map(p => p.symbol),
  lists: [{ id: 'demo-1', version: 1, name: 'Energy and space', names: ['KITE', 'ORBT', 'HELX'].map(pin) }, { id: 'demo-2', version: 2, name: 'To read about', names: ['NOVA', 'LUMA'].map(pin) }],
});
