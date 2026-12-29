// Building the universe (ENG-001 to 007): the pool, ranked by what the providers say today. Run once a month and on demand.
import trading from '../../../../config/trading.json';
import seed from '../../../../config/universe.seed.json';
import type { Assets, Prices, Reference } from '../providers/types.ts';
import type { Drop } from '../providers/client.ts';
import { inDollars } from '../providers/reference.ts';
import { openMembers, saveUniverse } from '../storage/universe.ts';
import { changePct, selectCoins, selectShares, type Candidate, type Dropped, type Renamed } from './universe.ts';

/** One step of a Workflow, or the function itself in a test: its result is kept, so a later failure does not repeat it. */
export type Do = <T extends Rpc.Serializable<T>>(name: string, work: () => Promise<T>) => Promise<T>;
/** `drops` is the client's own list of the calls it gave up on. */
export interface Sources { assets: Assets; reference: Reference; prices: Prices; drops: readonly Drop[] }
/** `sources` makes them afresh, because each step needs its own client. */
export interface BuildDeps { db: D1Database; sources: () => Sources; step: Do; londonDate: string; now: () => string; sizes?: Partial<Sizes> }
interface Sizes { us: number; global: number; crypto: number }

/** A company whose country is not what it was, so it may have changed group. The run records it. */
export interface Moved { symbol: string; from: string; to: string }

export type Built =
  | { outcome: 'saved'; version: string; members: number; changedPct: number; dropped: Dropped[]; moved: Moved[]; renamed: Renamed[] }
  /** Nothing was changed: the universe in force stays, and the Owner is asked. */
  | { outcome: 'refused'; reason: string; changedPct: number; dropped: Dropped[] };

const PROFILES_A_STEP = 30;
const DAY = 86_400_000;
const dayBefore = (date: string, days: number): string => new Date(Date.parse(date) - days * DAY).toISOString().slice(0, 10);
const { UNIVERSE_US, UNIVERSE_GLOBAL, UNIVERSE_CRYPTO, UNIVERSE_ALLOW_OTC, REBUILD_MAX_CHANGE_PCT } = trading.universe;

export async function buildUniverse({ db, sources, step, londonDate, now, sizes }: BuildDeps): Promise<Built> {
  const size: Sizes = { us: UNIVERSE_US, global: UNIVERSE_GLOBAL, crypto: UNIVERSE_CRYPTO, ...sizes };
  // The providers' day: a run in the evening in London asks for days that have ended everywhere.
  const lastDay = dayBefore(londonDate, 1);
  const need = (complete: boolean, what: string): void => { if (!complete) throw new Error(`${what} could not be read whole`); };

  const listed = await step('universe assets', async () => {
    const { assets } = sources();
    const all: { symbol: string; name: string; exchange: string; tradable: boolean; fractionable: boolean }[] = [];
    for (const exchange of ['NYSE', 'NASDAQ', ...(UNIVERSE_ALLOW_OTC ? ['OTC'] : [])]) {
      const got = await assets.shares(exchange, seed.stocks);
      need(got.complete, `the ${exchange} list`);
      all.push(...got.rows.map(({ symbol, name, exchange: at, tradable, fractionable }) => ({ symbol, name, exchange: at, tradable, fractionable })));
    }
    return all;
  });
  const perDollar = await step('universe rates', async () => {
    const rates = await sources().reference.perDollar();
    if (!rates) throw new Error('the exchange rates could not be read');
    return [...rates];
  });
  const rates = new Map(perDollar);

  const companies = new Map<string, Candidate['company']>();
  for (let k = 0; k < listed.length; k += PROFILES_A_STEP) {
    const group = listed.slice(k, k + PROFILES_A_STEP).map(a => a.symbol);
    const found = await step(`universe profiles ${k / PROFILES_A_STEP + 1}`, async () => {
      const { reference, drops } = sources();
      const all: { symbol: string; company: { name: string | null; country: string; sector: string; marketCapUsd: number | null } | null }[] = [];
      for (const symbol of group) {
        const p = await reference.profile(symbol);
        all.push({ symbol, company: p && { name: p.name, country: p.country, sector: p.sector, marketCapUsd: inDollars(p.marketCap, p.currency, rates) } });
      }
      // A company Finnhub does not know is left out. One we could not ask about must not be: the step runs again.
      if (drops.length) throw new Error(`${drops.length} company profiles could not be read`);
      return all;
    });
    for (const { symbol, company } of found) companies.set(symbol, company);
  }

  const volumes = new Map(await step('universe volumes', async () => {
    const got = await sources().prices.shares(listed.map(a => a.symbol), dayBefore(londonDate, 30), lastDay, 'sip');
    need(got.complete, 'the traded volumes');
    const sums = new Map<string, { dollars: number; days: number }>();
    for (const b of got.rows) { const s = sums.get(b.symbol) ?? { dollars: 0, days: 0 }; sums.set(b.symbol, { dollars: s.dollars + Number(b.close) * Number(b.volume), days: s.days + 1 }); }
    return [...sums].map(([symbol, s]): [string, number] => [symbol, s.dollars / s.days]);
  }));

  const coins = await step('universe coins', async () => {
    const { assets, reference, prices } = sources();
    const known = await assets.coins();
    need(known.complete, 'the coin list');
    const pool = known.rows.filter(a => seed.coins.includes(a.symbol));
    const figures = await reference.coins(pool.map(a => a.symbol));
    need(figures.complete, "the coins' market values");
    const bars = await prices.coins(pool.map(a => a.symbol), lastDay, lastDay);
    need(bars.complete, "the coins' prices");
    const value = new Map(figures.rows.map(f => [f.symbol, f.marketCapUsd]));
    return pool.map(a => ({ symbol: a.symbol, name: a.name, tradable: a.tradable, marketCapUsd: value.get(a.symbol) ?? null, priced: !bars.missing.includes(a.symbol), qtyStep: a.qtyStep!, priceStep: a.priceStep! }));
  });

  return step('universe save', async (): Promise<Built> => {
    const shares = selectShares(listed.map(a => ({ symbol: a.symbol, assetName: a.name, exchange: a.exchange, tradable: a.tradable, fractionable: a.fractionable, company: companies.get(a.symbol) ?? null, dollarVolume: volumes.get(a.symbol) ?? 0 })), size, UNIVERSE_ALLOW_OTC, String(trading.sizing.QTY_STEP_SHARES));
    const crypto = selectCoins(coins, size.crypto, seed.exclude_always);
    const members = [...shares.members, ...crypto.members];
    const seen = new Set([...listed, ...coins].map(a => a.symbol));
    const dropped = [...[...seed.stocks, ...seed.coins].filter(s => !seen.has(s)).map(symbol => ({ symbol, reason: 'not in the list of what Alpaca trades' })), ...shares.dropped, ...crypto.dropped];

    const current = await openMembers(db);
    const was = new Map(current.map(m => [m.symbol, m.country]));
    const moved = shares.members.flatMap(({ symbol, country }): Moved[] => { const from = was.get(symbol); return from && country && from !== country ? [{ symbol, from, to: country }] : []; });
    const changedPct = changePct(current.map(m => m.symbol), members.map(m => m.symbol));
    const short = (['us', 'global', 'crypto'] as const).filter(g => members.filter(m => m.group === g).length < size[g]);
    if (short.length) return { outcome: 'refused', reason: `not enough names for: ${short.join(', ')}`, changedPct, dropped };
    if (changedPct > REBUILD_MAX_CHANGE_PCT) return { outcome: 'refused', reason: `it would replace ${Math.round(changedPct)}% of the names`, changedPct, dropped };
    const { version } = await saveUniverse(db, londonDate, members, now());
    return { outcome: 'saved', version, members: members.length, changedPct, dropped, moved, renamed: shares.renamed };
  });
}
