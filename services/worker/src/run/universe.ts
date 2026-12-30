// Who is in the universe (ENG-001 to 003, ENG-006, docs/30-engine-spec.md section 1). Pure: what the providers said comes in,
// the members and everyone left out, with the reason, go out.
import { properName } from '../providers/check.ts';

/** What the largest is: a company's market value, or the dollars traded in it on a usual day (ADR-019). */
export type RankBy = 'market_value' | 'dollars_traded';

export interface Candidate {
  symbol: string;
  /** The name in Alpaca's asset list, which says what kind of security it is. */
  assetName: string;
  exchange: string;
  tradable: boolean;
  fractionable: boolean;
  /** Null when the company's profile could not be had. */
  company: { name: string | null; country: string; sector: string; marketCapUsd: number | null; /** SEC's id: the same for all share classes of one company. */ companyId?: string } | null;
  /** Dollars traded on a usual day: decides between two share classes of one company, and the rank when that is what ranks. */
  dollarVolume: number;
}
/** A company Alpaca's list gave no plain name for, and what is shown in its place. The company stays. */
export interface Renamed { symbol: string; shown: string }
export type Group = 'us' | 'global' | 'crypto';
/** `qtyStep` and `priceStep` as in the asset list; a share takes its quantity step from config/trading.json. */
export interface Member { symbol: string; name: string; group: Group; sector: string; country: string | null; exchange: string; marketCapUsd: number | null; rank: number; qtyStep: string; priceStep: string | null; /** Where the name came from. */ nameSource: NameSource }
export type NameSource = 'alpaca' | 'finnhub' | 'symbol';
export interface Dropped { symbol: string; reason: string }
export interface Selection { members: Member[]; dropped: Dropped[]; renamed: Renamed[] }

const NOT_A_COMPANY = /\b(ETF|ETN|ETP|Fund|Preferred|Preference|Pfd|Warrants?|Rights?|Units?|Notes?|Debentures?|Bonds?)\b/i;
/** "Units" and "Rights" can be part of what a real company is called; as the kind of security they come last. */
export const isExcludedKind = (listed: string): boolean => {
  // "American Depositary Shares (Each repstg 500 Preferred shares)" is the share itself: what one stands for says nothing of its kind.
  const assetName = listed.replace(/(\bAmerican Depositary (?:Shares?|Receipts?)|\bAD[RS]s?)\b[\s,(]*(?:each\s+)?re(?:presenting|presents|pstg|p)\b.*$/i, '$1');
  const kind = NOT_A_COMPANY.exec(assetName)?.[1];
  if (!kind) return false;
  return /^(rights?|units?|notes?|bonds?)$/i.test(kind) ? new RegExp(`\\b${kind}\\b[^A-Za-z]*(due\\b.*)?$`, 'i').test(assetName) : true;
};

/** The company's name in Alpaca's list, without the kind of security after it. Null when it is not plainly a name. */
export const listedName = (assetName: string): string | null =>
  properName(assetName.replace(/(?:,|\s+-)?\s+(?:Class\s+[A-Z]\s+)?(?:(?:Registered|Subordinate Voting|Limited Voting|New York Registry|Common|Ordinary) (?:Ordinary )?(?:Stock|Shares?)|Capital Stock|Ordinary Shares?|(?:Sponsored\s+)?American Depositary (?:Shares?|Receipts?)|(?:Sponsored\s+)?AD[RS]s?)\b.*$/i, '').replace(/,?\s+Class\s+[A-Z]$/i, ''));

const companyKey = (name: string): string => name.toLowerCase().replace(/\b(class|cl)\s+[a-c]\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** `size` is what ranks. */
interface Sized { member: Omit<Member, 'rank'>; size: number }
const bySize = (a: Sized, b: Sized): number => b.size - a.size || (a.member.symbol < b.member.symbol ? -1 : 1);

export function selectShares(candidates: readonly Candidate[], sizes: { us: number; global: number }, allowOtc: boolean, qtyStep: string, rankBy: RankBy = 'market_value'): Selection {
  const dropped: Dropped[] = [];
  const exchanges = new Set(['NYSE', 'NASDAQ', ...(allowOtc ? ['OTC'] : [])]);
  const companies = new Map<string, Sized & { volume: number }>();
  for (const c of candidates) {
    const no = (reason: string): void => { dropped.push({ symbol: c.symbol, reason }); };
    if (!c.tradable || !c.fractionable) { no('not tradable in fractions'); continue; }
    if (!exchanges.has(c.exchange)) { no(`listed on ${c.exchange || 'no exchange'}`); continue; }
    if (isExcludedKind(c.assetName)) { no('not a common share'); continue; }
    if (!c.company) { no('no company record'); continue; }
    const size = rankBy === 'market_value' ? c.company.marketCapUsd : c.dollarVolume || null;
    if (size === null) { no(rankBy === 'market_value' ? 'market value not known in dollars' : 'not traded on most of the last 30 days'); continue; }
    // Alpaca's name first: Finnhub's data is not to reach the model, and a name is on every sheet.
    const listed = listedName(c.assetName), name = listed ?? c.company.name ?? c.symbol;
    const nameSource: NameSource = listed ? 'alpaca' : c.company.name ? 'finnhub' : 'symbol';
    const member = { symbol: c.symbol, name, group: c.company.country === 'US' ? 'us' as const : 'global' as const, sector: c.company.sector, country: c.company.country, exchange: c.exchange, marketCapUsd: c.company.marketCapUsd, qtyStep, priceStep: null, nameSource };
    // One company by SEC's id, or by the profile's name, which are the same for all its share classes.
    const key = c.company.companyId ?? companyKey(c.company.name ?? name);
    const other = companies.get(key);
    if (other && (other.volume > c.dollarVolume || (other.volume === c.dollarVolume && other.member.symbol < c.symbol))) { no(`another share class of ${other.member.symbol}`); continue; }
    if (other) dropped.push({ symbol: other.member.symbol, reason: `another share class of ${c.symbol}` });
    companies.set(key, { member, size, volume: c.dollarVolume });
  }
  const members = (['us', 'global'] as const).flatMap(group => {
    const ranked = [...companies.values()].filter(c => c.member.group === group).sort(bySize).map(c => c.member);
    for (const m of ranked.slice(sizes[group])) dropped.push({ symbol: m.symbol, reason: `below the ${sizes[group]} largest` });
    return ranked.slice(0, sizes[group]).map((m, k) => ({ ...m, rank: k + 1 }));
  });
  return { members, dropped, renamed: members.filter(m => m.nameSource !== 'alpaca').map(m => ({ symbol: m.symbol, shown: m.name })) };
}

export interface CoinCandidate { symbol: string; name: string; tradable: boolean; marketCapUsd: number | null; dollarVolume: number; /** It has a daily bar for the last finished day. */ priced: boolean; qtyStep: string; priceStep: string }

export function selectCoins(candidates: readonly CoinCandidate[], size: number, excluded: readonly string[], rankBy: RankBy = 'market_value'): Selection {
  const dropped: Dropped[] = [];
  const kept: Sized[] = [];
  for (const c of candidates) {
    const size = rankBy === 'market_value' ? c.marketCapUsd : c.dollarVolume || null;
    const reason = excluded.includes(c.symbol) || /\bwrapped\b|\bstaked\b|\b(usd|dollar) coin\b|stablecoin/i.test(c.name) ? 'a stablecoin or a wrapped coin'
      : !c.symbol.endsWith('/USD') ? 'not traded against the dollar'
      : !c.tradable ? 'not tradable'
      : size === null ? (rankBy === 'market_value' ? 'market value not known' : 'not traded on most of the last 30 days')
      : !c.priced ? 'no current price history' : null;
    if (reason) dropped.push({ symbol: c.symbol, reason });
    else kept.push({ size: size!, member: { symbol: c.symbol, name: c.name, group: 'crypto', sector: 'Crypto', country: null, exchange: 'CRYPTO', marketCapUsd: c.marketCapUsd, qtyStep: c.qtyStep, priceStep: c.priceStep, nameSource: c.name === c.symbol.slice(0, c.symbol.indexOf('/')) ? 'symbol' : 'alpaca' } });
  }
  const ranked = kept.sort(bySize).map(k => k.member);
  for (const m of ranked.slice(size)) dropped.push({ symbol: m.symbol, reason: `below the ${size} largest` });
  return { members: ranked.slice(0, size).map((m, k) => ({ ...m, rank: k + 1 })), dropped, renamed: [] };
}

/** The share of today's members that a rebuild would replace, in percent. A first build replaces nobody. */
export function changePct(now: readonly string[], next: readonly string[]): number {
  if (!now.length) return 0;
  const stay = new Set(next);
  return (now.filter(s => !stay.has(s)).length * 100) / now.length;
}
