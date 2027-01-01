// Building the universe (ENG-001 to 007): the pool, ranked by what the providers say today. Run once a month and on demand.
import trading from '../../../../config/trading.json';
import seed from '../../../../config/universe.seed.json';
import { sec } from '../../../../config/providers.json';
import type { Env } from '../env.ts';
import type { SecFacts } from '../providers/sec.ts';
import type { Assets, Prices, Reference } from '../providers/types.ts';
import { ProviderClient, type ClientOptions, type Drop } from '../providers/client.ts';
import { inDollars } from '../providers/reference.ts';
import { openMembers, rankedBy, saveUniverse } from '../storage/universe.ts';
import { few } from './collect.ts';
import { mayWait, type Waiting } from './let-in.ts';
import { changePct, selectCoins, selectShares, type Candidate, type Dropped, type RankBy, type Renamed } from './universe.ts';

/** One step of a Workflow, or the function itself in a test: its result is kept, so a later failure does not repeat it. */
export type Do = <T extends Rpc.Serializable<T>>(name: string, work: () => Promise<T>) => Promise<T>;
/** `drops` is the client's own list of the calls it gave up on. */
interface Sources { assets: Assets; reference: Reference; companies: Pick<SecFacts, 'companies' | 'company'>; prices: Prices; drops: readonly Drop[] }
/** `sources` makes them afresh, because each step needs its own client. */
export interface BuildDeps { db: D1Database; sources: () => Sources; step: Do; londonDate: string; now: () => string; /** Puts a list by that waits for a person, and gives its name. */ keep: (waiting: Waiting) => Promise<string>; sizes?: Partial<Sizes>; rankBy?: RankBy; /** More than this, in percent, of SEC's records without an address or an industry code, or of the names without a price on most of the last 30 days: something is wrong with the answers, and nothing is built from them. */ unreadMaxPct?: number; }
interface Sizes { us: number; global: number; crypto: number }

/** A company whose country is not what it was, so it may have changed group. The run records it. */
interface Moved { symbol: string; from: string; to: string }

/** How many of the pool's coins had a usual day. Null when market values rank. */
interface CoinDays { usual: number; of: number }

export type Built =
  | { outcome: 'saved'; version: string; members: number; changedPct: number; dropped: Dropped[]; moved: Moved[]; renamed: Renamed[]; rankBy: RankBy; /** Without a whole record at SEC: left out without an address, in "Other" without an industry. */ unread: string[]; /** Without a price on at least half of the last 30 days' sessions, so left out when that is what ranks. */ unpriced: string[]; coinDays: CoinDays | null }
  /** Nothing was changed: the universe in force stays, and the Owner is asked. */
  | { outcome: 'refused'; /** Good in itself, and kept under this name until a person has read it. `first`: there is no list in force yet. */ waits?: { name: string; members: number; first: boolean }; reason: string; changedPct: number; dropped: Dropped[]; unread: string[]; unpriced: string[]; coinDays: CoinDays | null };

/** The groups in words for the Owner, who reads why a build gave no list. */
const GROUPS = { us: 'US companies', global: 'companies from elsewhere', crypto: 'coins' };
const PROFILES_A_STEP = 30, UNREAD_MAX_PCT = 3, FIRST = 10;
const DAY = 86_400_000;
/** What one build asks SEC for: its list of companies, and a record for each share of the pool. */
export const BUILD_CALLS = seed.stocks.length + 1;
/** When SEC's day runs short the build gives way, never the evening run: this client stops at the list's own part of the day (config/providers.json). */
export const listClient = (env: Env, options: ClientOptions = {}): ProviderClient => new ProviderClient(env, { ...options, within: { sec: sec.list_per_day } });
/** Whether a whole build still fits into that part. */
export const buildFits = (callsToday: number): boolean => callsToday + BUILD_CALLS <= sec.list_per_day;
export const NOT_LISTED = 'not in the list of what Alpaca trades';
const FIRST_LIST = 'the first list waits until it has been read';
/** Left out by the rules themselves; anything else is a name the Owner may miss. */
const BY_RULE = /^(below the |another share class|a stablecoin)/;
/** Who was left out and why, in words for the Owner: "No address at SEC: AAA, BBB". */
export function leftOut(dropped: readonly Dropped[]): { count: number; words: string } {
  const by = missed(dropped);
  return { count: by.flatMap(b => b.symbols).length, words: by.map(b => `${b.reason[0]!.toUpperCase()}${b.reason.slice(1)}: ${few(b.symbols)}`).join('. ') };
}
/** The same by reason, every name. */
export function missed(dropped: readonly Dropped[]): { reason: string; symbols: string[] }[] {
  const by = new Map<string, string[]>();
  for (const { symbol, reason } of dropped) if (!BY_RULE.test(reason)) by.set(reason, [...(by.get(reason) ?? []), symbol]);
  return [...by].map(([reason, symbols]) => ({ reason, symbols }));
}
const dayBefore = (date: string, days: number): string => new Date(Date.parse(date) - days * DAY).toISOString().slice(0, 10);
/**
 * Dollars traded on a usual day, by name: the median over all the market's days in these bars, a day without a bar being none. So one
 * very large day puts no name first, and a name that traded on fewer than half of the days has no usual day.
 */
function usualDollars(bars: readonly { symbol: string; sessionDate: string; close: string; volume: string }[]): [string, number][] {
  const days = new Set(bars.map(b => b.sessionDate)).size, by = new Map<string, number[]>();
  for (const b of bars) { const own = by.get(b.symbol), dollars = Number(b.close) * Number(b.volume); if (own) own.push(dollars); else by.set(b.symbol, [dollars]); }
  return [...by].map(([symbol, own]) => {
    const all = [...own, ...Array<number>(days - own.length).fill(0)].sort((x, y) => x - y), half = Math.floor(days / 2);
    return [symbol, days % 2 ? all[half]! : (all[half - 1]! + all[half]!) / 2];
  });
}
const { UNIVERSE_US, UNIVERSE_GLOBAL, UNIVERSE_CRYPTO, UNIVERSE_ALLOW_OTC, REBUILD_MAX_CHANGE_PCT } = trading.universe;

export async function buildUniverse({ db, sources, step, londonDate, now, keep, sizes, rankBy = trading.universe.RANK_BY as RankBy, unreadMaxPct = UNREAD_MAX_PCT }: BuildDeps): Promise<Built> {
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
  /** Names SEC has no whole record of. Worked out from what the steps have kept, so a build that starts again counts the same. */
  const unread: string[] = [];
  const companies = rankBy === 'market_value' ? await fromProfiles() : await fromRecords();

  /** Finnhub's profiles, with each market value in dollars. */
  async function fromProfiles(): Promise<Map<string, Candidate['company']>> {
    const perDollar = await step('universe rates', async () => {
      const rates = await sources().reference.perDollar();
      if (!rates) throw new Error('the exchange rates could not be read');
      return [...rates];
    });
    const rates = new Map(perDollar);

    const found = new Map<string, Candidate['company']>();
    for (let k = 0; k < listed.length; k += PROFILES_A_STEP) {
      const group = listed.slice(k, k + PROFILES_A_STEP).map(a => a.symbol);
      const some = await step(`universe profiles ${k / PROFILES_A_STEP + 1}`, async () => {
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
      for (const { symbol, company } of some) found.set(symbol, company);
    }
    return found;
  }

  /** SEC's records: where the company is and what it does. They hold no market value, and none is made up (ADR-019). */
  async function fromRecords(): Promise<Map<string, Candidate['company']>> {
    const ids = await step('universe company ids', async () => {
      const all = await sources().companies.companies(listed.map(a => a.symbol));
      if (!all) throw new Error("SEC's list of companies could not be read");
      return [...all];
    });
    const found = new Map<string, Candidate['company']>();
    for (let k = 0; k < ids.length; k += PROFILES_A_STEP) {
      const some = await step(`universe records ${k / PROFILES_A_STEP + 1}`, async () => {
        const { companies: from, drops } = sources();
        const all: { symbol: string; company: { name: null; country: string; sector: string | null; marketCapUsd: null; companyId: string } | null }[] = [];
        for (const [symbol, cik] of ids.slice(k, k + PROFILES_A_STEP)) { const c = await from.company(cik); all.push({ symbol, company: c && { name: null, ...c, marketCapUsd: null, companyId: cik } }); }
        if (drops.length) throw new Error(`${drops.length} company records could not be read`);
        return all;
      });
      for (const { symbol, company } of some) {
        if (!company?.sector) unread.push(symbol);
        found.set(symbol, company && { ...company, sector: company.sector ?? 'Other' });
      }
    }
    unread.push(...listed.map(a => a.symbol).filter(s => !found.has(s)));
    return found;
  }

  const volumes = new Map(await step('universe volumes', async () => {
    const got = await sources().prices.shares(listed.map(a => a.symbol), dayBefore(londonDate, 30), lastDay, 'sip');
    need(got.complete, 'the traded volumes');
    return usualDollars(got.rows);
  }));
  /** When market values rank, the volume only decides between share classes. */
  const unpriced = rankBy === 'dollars_traded' ? listed.map(a => a.symbol).filter(s => !volumes.get(s)) : [];

  const coins = await step('universe coins', async () => {
    const { assets, reference, prices } = sources();
    const known = await assets.coins();
    need(known.complete, 'the coin list');
    const pool = known.rows.filter(a => seed.coins.includes(a.symbol));
    const byValue = rankBy === 'market_value';
    const figures = byValue ? await reference.coins(pool.map(a => a.symbol)) : null;
    if (figures) need(figures.complete, "the coins' market values");
    const bars = await prices.coins(pool.map(a => a.symbol), byValue ? lastDay : dayBefore(londonDate, 30), lastDay);
    need(bars.complete, "the coins' prices");
    const value = new Map(figures?.rows.map(f => [f.symbol, f.marketCapUsd]));
    const priced = new Set(bars.rows.filter(b => b.sessionDate === lastDay).map(b => b.symbol)), traded = new Map(usualDollars(bars.rows));
    return pool.map(a => ({ symbol: a.symbol, name: a.name, tradable: a.tradable, marketCapUsd: value.get(a.symbol) ?? null, dollarVolume: traded.get(a.symbol) ?? 0, priced: priced.has(a.symbol), qtyStep: a.qtyStep!, priceStep: a.priceStep! }));
  });

  const coinDays: CoinDays | null = rankBy === 'dollars_traded' ? { usual: coins.filter(c => c.dollarVolume > 0).length, of: seed.coins.length } : null;

  return step('universe save', async (): Promise<Built> => {
    const shares = selectShares(listed.map(a => ({ symbol: a.symbol, assetName: a.name, exchange: a.exchange, tradable: a.tradable, fractionable: a.fractionable, company: companies.get(a.symbol) ?? null, dollarVolume: volumes.get(a.symbol) ?? 0 })), size, UNIVERSE_ALLOW_OTC, String(trading.sizing.QTY_STEP_SHARES), rankBy);
    const crypto = selectCoins(coins, size.crypto, seed.exclude_always, rankBy);
    const members = [...shares.members, ...crypto.members];
    const seen = new Set([...listed, ...coins].map(a => a.symbol));
    const dropped = [...[...seed.stocks, ...seed.coins].filter(s => !seen.has(s)).map(symbol => ({ symbol, reason: NOT_LISTED })), ...shares.dropped, ...crypto.dropped];

    if (unread.length * 100 > listed.length * unreadMaxPct) return { outcome: 'refused', reason: `SEC's record of ${unread.length} of ${listed.length} companies could not be read whole`, changedPct: 0, dropped, unread, unpriced, coinDays };
    if (unpriced.length * 100 > listed.length * unreadMaxPct) return { outcome: 'refused', reason: `${unpriced.length} of ${listed.length} companies had no usual price in the last 30 days`, changedPct: 0, dropped, unread, unpriced, coinDays };
    const current = await openMembers(db);
    // The first of each group in force never go for want of an answer: they were there a month ago, so it is the answer that is wrong.
    const silent = new Set([...unpriced, ...coins.filter(c => !c.priced).map(c => c.symbol)]), unknown = new Set(listed.map(a => a.symbol).filter(s => !companies.get(s)));
    const without = ([['price', silent], ['company record', unknown]] as const).flatMap(([what, names]) => { const first = current.filter(m => m.rank <= FIRST && names.has(m.symbol)).map(m => m.symbol); return first.length ? [`no ${what} for ${first.join(', ')}`] : []; });
    if (without.length) return { outcome: 'refused', reason: `${without.join(' and ')}, among the first ${FIRST} of the list`, changedPct: 0, dropped, unread, unpriced, coinDays };
    const was = new Map(current.map(m => [m.symbol, m.country]));
    // Two sources write a country in two ways, so they are compared only within one.
    const moved = current.length && rankedBy(current[0]!.version) !== rankBy ? [] : shares.members.flatMap(({ symbol, country }): Moved[] => { const from = was.get(symbol); return from && country && from !== country ? [{ symbol, from, to: country }] : []; });
    const changedPct = changePct(current.map(m => m.symbol), members.map(m => m.symbol));
    const short = (['us', 'global', 'crypto'] as const).filter(g => members.filter(m => m.group === g).length < size[g]);
    if (short.length) return { outcome: 'refused', reason: `too few ${short.map(g => GROUPS[g]).join(' and ')}`, changedPct, dropped, unread, unpriced, coinDays };
    const inForce = current[0]?.version ?? null, tooMuch = changedPct > REBUILD_MAX_CHANGE_PCT, may = mayWait(inForce, rankBy);
    if (inForce === null || tooMuch) {
      const waits = may && { name: await keep({ londonDate, rankBy, replaces: inForce, members, dropped }), members: members.length, first: inForce === null };
      const reason = inForce === null ? FIRST_LIST : `it would replace ${Math.round(changedPct)}% of the names${may ? ', because they are ranked in another way now' : ''}`;
      return { outcome: 'refused', ...(waits && { waits }), reason, changedPct, dropped, unread, unpriced, coinDays };
    }
    const { version } = await saveUniverse(db, londonDate, members, now(), rankBy);
    return { outcome: 'saved', version, members: members.length, changedPct, dropped, moved, renamed: shares.renamed, rankBy, unread, unpriced, coinDays };
  });
}
