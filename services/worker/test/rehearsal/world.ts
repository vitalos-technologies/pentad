// An invented market for the dress rehearsal: one price path, seen by the pretend broker and by the pretend price provider alike.
// Every name, price and story is made up.
import { parseDecimal as d } from '@pentad/core/decimal';
import type { FakeMarket } from '../../src/broker/fake.ts';
import { fakeProviders } from '../../src/providers/fake.ts';
import type { Transport } from '../../src/providers/client.ts';
import { fromNewYork } from '../../src/providers/zones.ts';

const DAY = 86_400_000;
export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const addDay = (day: string, n: number): string => dayOf(Date.parse(day) + n * DAY);
export const COIN = 'COIN/USD';
/** The day the prices are counted from, and the first one there is. */
const ZERO = '2026-12-21', FIRST = '2025-11-03', LAST = '2027-01-29';
const HOLIDAYS = ['2025-11-27', '2025-12-25', '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25', '2027-01-01', '2027-01-18'];
const HALF = ['2025-11-28', '2025-12-24', '2026-11-27', '2026-12-24'];
export const isSession = (day: string): boolean => ![0, 6].includes(new Date(day).getUTCDay()) && !HOLIDAYS.includes(day);
const DAYS = Array.from({ length: Math.round((Date.parse(LAST) - Date.parse(FIRST)) / DAY) + 1 }, (_, k) => addDay(FIRST, k));
export const SESSIONS = DAYS.filter(isSession).map(day => ({ day, open: fromNewYork(day, '09:30'), close: fromNewYork(day, HALF.includes(day) ? '13:00' : '16:00') }));
/** The newest session whose close has passed. */
export const lastSession = (now: string): string => SESSIONS.filter(s => Date.parse(s.close) <= Date.parse(now)).at(-1)!.day;

/** What each costs on day zero, and by how much it goes up a day, in cents. */
const NAMES: Record<string, { base: number; step: number }> = {
  NOVA: { base: 41_260, step: 20 }, PART: { base: 5_000, step: 3 }, SPLT: { base: 20_000, step: 10 }, DIVI: { base: 10_000, step: 5 }, LEFT: { base: 8_000, step: 4 }, FALL: { base: 6_000, step: 3 }, IDLE: { base: 3_000, step: 1 },
  /** The fund the weekly report compares with. It is in no list and at no broker. */ SPY: { base: 50_000, step: 25 },
  [COIN]: { base: 18_350, step: 9 },
};
export const SHARES = Object.keys(NAMES).filter(s => s !== COIN && s !== 'SPY');
export const SPLIT = { symbol: 'SPLT', exDate: '2026-12-30', known: '2026-12-28T12:00:00Z' };
export const DIVIDEND = { symbol: 'DIVI', exDate: '2026-12-29', perShare: 0.5, known: '2026-12-23T12:00:00Z', paid: '2026-12-31' };
/** Moves of their own: from this time on, by this share of the usual price. */
const MOVES: Record<string, [at: string, share: number][]> = {
  FALL: [['2026-12-30T16:30:00Z', 0.85]], // through its stop, in the session after it was bought
  [COIN]: [['2026-12-30T02:07:00Z', 0.915], ['2026-12-30T02:20:00Z', 0.9]], // in the night, through its stop and not at once through its limit
};
/** The price at a moment, in cents, as it was traded then. */
function raw(symbol: string, at: number): number {
  const { base, step } = NAMES[symbol]!, k = Math.round((Date.parse(dayOf(at)) - Date.parse(ZERO)) / DAY);
  const share = (MOVES[symbol] ?? []).filter(([from]) => Date.parse(from) <= at).at(-1)?.[1] ?? 1, whole = Math.round((base + k * step) * share);
  return symbol === SPLIT.symbol && at >= Date.parse(SPLIT.exDate) ? Math.round(whole / 2) : whole;
}
const text = (cents: number): string => (cents / 100).toFixed(2);

/** Every time at which a price changes: a share's in its sessions only, a coin's at midnight, and the moves. */
function points(symbol: string): { at: string; price: bigint }[] {
  const from = Date.parse('2026-12-14'), usual = symbol === COIN ? DAYS.map(day => `${day}T00:00:00Z`) : SESSIONS.map(s => s.open);
  const times = [...usual, ...(MOVES[symbol] ?? []).map(([at]) => at)].filter(at => Date.parse(at) >= from).sort((a, b) => Date.parse(a) - Date.parse(b));
  // The shares are twice as many before the market opens on the day of a split, and a broker then shows half the price.
  const early = symbol === SPLIT.symbol ? [{ at: `${SPLIT.exDate}T09:00:00Z`, price: d(text(raw(symbol, Date.parse(`${SPLIT.exDate}T09:00:00Z`)))) }] : [];
  return [...times.map(at => ({ at, price: d(text(raw(symbol, Date.parse(at)))) })), ...early].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export const market = (name: string): FakeMarket => ({
  name, cashCents: 10_000_000n, sessions: SESSIONS.map(({ open, close }) => ({ open, close })),
  assets: [
    ...SHARES.map(symbol => ({ symbol, assetClass: 'us_equity' as const, tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null })),
    { symbol: COIN, assetClass: 'crypto' as const, tradable: true, fractionable: true, qtyStep: d('0.0001'), priceStep: d('0.01'), minQty: d('0.0001') },
  ],
  prices: Object.fromEntries(Object.keys(NAMES).map(s => [s, points(s)])),
});

/** A day's bar as the provider gives it at `now`: adjusted for the split and the dividend that have had their day, and only as far as the day has come. */
function bar(symbol: string, day: string, now: number): object | null {
  const session = SESSIONS.find(s => s.day === day), start = Date.parse(symbol === COIN ? `${day}T00:00:00Z` : session?.open ?? ''), end = Math.min(now, symbol === COIN ? Date.parse(day) + DAY - 1 : Date.parse(session?.close ?? '') - 1);
  if (!(start <= end)) return null;
  const inside = [start, ...(MOVES[symbol] ?? []).map(([at]) => Date.parse(at)).filter(at => at > start && at <= end), end].map(at => raw(symbol, at));
  const today = dayOf(now), split = symbol === SPLIT.symbol && today >= SPLIT.exDate && day < SPLIT.exDate ? 2 : 1;
  const paid = symbol === DIVIDEND.symbol && today >= DIVIDEND.exDate && day < DIVIDEND.exDate ? 1 - (DIVIDEND.perShare * 100) / raw(symbol, Date.parse(addDay(DIVIDEND.exDate, -1))) : 1;
  const shown = inside.map(c => Number(((c / 100 / split) * paid).toFixed(4)));
  return { t: symbol === COIN ? `${day}T00:00:00Z` : fromNewYork(day, '00:00'), o: shown[0], h: Math.max(...shown), l: Math.min(...shown), c: shown.at(-1), v: 1000 };
}

/** The price provider, SEC and the news, all from the same story. `down` says whether Alpaca answers at this moment. */
export const providers = (now: () => number, down: () => boolean): Transport => {
  const list = (url: URL, name: string): string[] => url.searchParams.get(name)?.split(',') ?? [], between = (url: URL): string[] => DAYS.filter(x => x >= (url.searchParams.get('start') ?? FIRST).slice(0, 10) && x <= (url.searchParams.get('end') ?? LAST).slice(0, 10));
  const bars = (url: URL): Response => Response.json({ next_page_token: null, bars: Object.fromEntries(list(url, 'symbols').map(s => [s, between(url).flatMap(x => bar(s, x, now()) ?? [])])) });
  const snapshot = (s: string): object => {
    const open = s === COIN || SESSIONS.some(x => Date.parse(x.open) <= now() && now() < Date.parse(x.close)), at = open ? now() - 1000 : Date.parse(SESSIONS.filter(x => Date.parse(x.close) <= now()).at(-1)!.close) - 1000;
    return { latestTrade: { t: new Date(at).toISOString(), p: raw(s, at) / 100, s: 1 }, minuteBar: { t: new Date(at - 60_000).toISOString(), c: raw(s, at) / 100 } };
  };
  const spelled = (s: string): string => s.replace('/', '');
  const answers = fakeProviders({
    'alpaca.calendar': url => Response.json(between(url).filter(isSession).map(date => ({ date, open: '09:30', close: HALF.includes(date) ? '13:00' : '16:00' }))),
    'alpaca.stock_bars': bars, 'alpaca.coin_bars': bars,
    'alpaca.stock_snapshots': url => Response.json(Object.fromEntries(list(url, 'symbols').map(s => [s, snapshot(s)]))),
    'alpaca.coin_snapshots': url => Response.json({ snapshots: Object.fromEntries(list(url, 'symbols').map(s => [s, snapshot(s)])) }),
    'alpaca.corporate_actions': url => {
      const asked = list(url, 'symbols'), types = list(url, 'types'), days = between(url), has = (x: { symbol: string; exDate: string; known: string }, type: string): boolean => asked.includes(x.symbol) && types.includes(type) && days.includes(x.exDate) && Date.parse(x.known) <= now();
      return Response.json({ next_page_token: null, corporate_actions: {
        ...(has(SPLIT, 'forward_split') && { forward_splits: [{ id: 'split-1', symbol: SPLIT.symbol, new_rate: 2, old_rate: 1, ex_date: SPLIT.exDate, process_date: SPLIT.exDate }] }),
        ...(has(DIVIDEND, 'cash_dividend') && { cash_dividends: [{ id: 'dividend-1', symbol: DIVIDEND.symbol, rate: DIVIDEND.perShare, special: false, foreign: false, currency: 'USD', ex_date: DIVIDEND.exDate, process_date: DIVIDEND.exDate }] }),
      } });
    },
    'alpaca.news': url => {
      const from = Date.parse(url.searchParams.get('start') ?? FIRST), asked = list(url, 'symbols');
      const news = [...SHARES, COIN].filter(s => asked.includes(spelled(s)) || asked.includes(s)).flatMap((s, k) => [0, 1, 2, 3, 4].map(n => {
        // Four hours apart, so that each is news of its own: a few hours' stories are one burst, of which two count (ADR-022).
        const at = Date.parse(dayOf(now())) + (3 + 4 * n) * 3_600_000;
        return { id: Date.parse(dayOf(now())) / 1000 + k * 10 + n, headline: `${s.replace('/', ' ')} example story number ${n + 1}`, author: 'A Writer', created_at: new Date(at).toISOString(), updated_at: new Date(at).toISOString(), summary: 'Demand is steady.', content: '', url: `https://news.example/${dayOf(now())}/${k}-${n}`, images: [], symbols: [spelled(s)], source: 'benzinga' };
      })).filter(n => Date.parse(n.created_at) >= from && Date.parse(n.created_at) <= now());
      return Response.json({ news, next_page_token: null });
    },
    'sec.tickers': () => Response.json(Object.fromEntries(SHARES.map((ticker, k) => [k, { cik_str: k + 1, ticker, title: `${ticker} Example Inc` }]))),
    // Each company told its results in November and nothing since: a share whose company has filed nothing at all is not bought (ADR-024).
    'sec.submissions': url => Response.json({ filings: { recent: { accessionNumber: [`${/CIK(\d{10})/.exec(url.pathname)![1]!}-26-000001`], filingDate: ['2026-11-02'], reportDate: ['2026-11-02'], acceptanceDateTime: ['2026-11-02T21:10:00.000Z'], form: ['8-K'], primaryDocument: ['a.htm'], items: ['2.02,9.01'], primaryDocDescription: ['8-K'] } } }),
    'sec.concept': () => new Response('', { status: 404 }),
  });
  return async request => (down() && new URL(request.url).hostname.endsWith('alpaca.markets') ? new Response('', { status: 503 }) : answers(request));
};
