// Screen 07 (APP-108, APP-305, ADR-040): what came with the evening run and what Alpaca has had since, put together as an edition or as one section's list. What the
// page fetches for itself stays here: no agent, no evening run, no news brake, no reading and no order asks for it (CMP-015), and no table holds it.
import type { News, NewsItem } from '@pentad/shared/schemas';
import { editionOf, listOf } from '@pentad/core/news/edition';
import type { Env } from '../env.ts';
import { heldNames, pinnedNames, shownNames } from '../storage/names.ts';
import { storedStories, usedBy, type Reader } from '../storage/read-news.ts';
import type { ClientOptions } from '../providers/client.ts';
import { beside, waitingNames } from './beside.ts';
import { byDay } from './by-day.ts';

const SHOWN = 30;
/** Each story is held against the others to find the same one twice, so there is an end to how many: those about the Owner's names first. */
const MOST_STORED = 300;
const mine = (n: NewsItem): number => Number(n.names.some(x => x.mine));

/** A section that is not there is All. No outlet has one yet. */
export async function frontPage(env: Env, accountId: string, wanted: string, now: string, asking: { client?: ClientOptions; alpaca?: boolean } = {}): Promise<Omit<News, 'as_of' | 'mode' | 'sample'>> {
  const tab = ['names', 'crypto', 'saved'].includes(wanted) ? wanted : 'all', db = env.DB, [names, held, pinned, waiting] = await Promise.all([shownNames(db), heldNames(db, accountId), pinnedNames(db, accountId), waitingNames(db, accountId, env.TRADING_MODE, now)]);
  const alpaca = await byDay(env, [...names.values()].filter(n => n.current).map(n => n.symbol), Date.parse(now), asking);
  const reader: Reader = { accountId, names, held, own: [...new Set([...pinned, ...held, ...waiting])] };
  const stories = (await storedStories(db, reader, 'recent', now, alpaca?.stories)).sort((a, b) => mine(b) - mine(a)).slice(0, MOST_STORED);
  const coins = new Set([...names.values()].filter(n => n.crypto).map(n => n.symbol)), ofCoins = listOf(stories, 'crypto', coins, now);
  const edition = tab === 'all' ? editionOf(stories, [], now) : null;
  if (edition?.lead) edition.lead.used_by = await usedBy(env, accountId, edition.lead);
  const list = tab === 'all' ? [] : tab === 'saved' ? await storedStories(db, reader, 'saved', now) : (tab === 'crypto' ? ofCoins : listOf(stories, tab, coins, now)).slice(0, SHOWN);
  const credit = await beside(db, edition ? [...(edition.lead ? [edition.lead] : []), ...edition.yours, ...edition.top] : list, edition?.latest ?? [], now);
  return {
    tab, waits: alpaca?.waits === true, alpaca: alpaca && { at: alpaca.at, state: alpaca.state }, sections: ['names', ...(ofCoins.length > 0 || tab === 'crypto' ? ['crypto' as const] : [])],
    outlets: [], edition, list, credit,
  };
}
