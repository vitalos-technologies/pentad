// What the outlets' feeds said last (DAT-062, ADR-040). They are asked when somebody opens the news page and at no other time, each about once in
// ten minutes at most, and never in the evening run's time. The answers are kept in one file that all copies of the Worker share and the next one overwrites: no
// table has a word of them, because the news brake and the agents read there. It isn't Cloudflare's own cache, which doesn't work behind Access.
import register from '../../../../config/news-outlets.json';
import type { Env } from '../env.ts';
import { mustWait } from '../intel/run.ts';
import type { ClientOptions } from '../providers/client.ts';
import { askOutlet, type FeedStory, type NoFeed } from '../providers/feeds.ts';
import { askOnce, screenFile } from '../storage/screen-files.ts';

export type Cover = 'navy' | 'wine' | 'pine' | 'plum' | 'slate' | 'rust' | 'teal' | 'ink';
export interface Outlet { id: string; name: string; initials: string; cover: Cover; /** It writes of coins alone. */ coins: boolean; site: string; feed: string; hosts: string[]; on: boolean }
export const OUTLETS = register.outlets as Outlet[];
/** `at`: when `stories` came. `tried`: when the outlet was asked last. `no`: what it did then, when it gave nothing. */
export interface Copy { at: string | null; tried: string; no: NoFeed | null; stories: FeedStory[] }
/** `old`: not of the last ten minutes, because its last answer failed or the evening run comes first, or while another page is asking it at this moment. */
export interface Told { outlet: Outlet; at: string; state: 'ok' | 'old'; stories: FeedStory[] }

type Copies = Partial<Record<string, Copy>>;

export const KEPT = 'news/outlets.json';
const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** An outlet is asked again after this long; one that sent us away is left alone for longer. */
const AGAIN = 10 * MINUTE, AFTER_A_NO = HOUR;
/** So long an answer may stand in for a newer one, and so old a story may be. */
const OLDEST_COPY = 24 * HOUR, OLDEST_STORY = 7 * 24 * HOUR;

export interface Asking { outlets?: readonly Outlet[]; client?: ClientOptions }

/** `waits`: some would have been asked, and the evening run comes first. An outlet with nothing to show is left out: the page doesn't speak of it, and Sources says why (`standing.ts`). */
export async function outletsNow(env: Env, now: number, { outlets = OUTLETS.filter(o => o.on), client = {} }: Asking = {}): Promise<{ waits: boolean; told: Told[] }> {
  if (outlets.length === 0) return { waits: false, told: [] };
  let kept = await screenFile<Copies>(env.RAW, KEPT) ?? {};
  const at = new Date(now).toISOString();
  const due = outlets.filter(({ id }) => { const c = kept[id]; return c === undefined || now - Date.parse(c.tried) >= (c.no === 'refused' ? AFTER_A_NO : AGAIN); });
  // Only a live Pentad asks anybody, unless a test hands the answers in.
  const asks = due.length > 0 && (env.DATA_SOURCE === 'live' || client.transport !== undefined), waits = asks && await mustWait(env.DB, now);
  if (asks && !waits) {
    const before = kept;
    kept = await askOnce<Copies>(env.RAW, KEPT, now, before, f => Object.values(f).some(c => c?.at), async () => {
      const said = new Map(await Promise.all(due.map(async (outlet): Promise<[string, Copy]> => {
        const got = await askOutlet(env, outlet, client, now), was = before[outlet.id], first = new Map(was?.stories.map(s => [s.url, s.at]));
        return [outlet.id, 'stories' in got ? { at, tried: at, no: null, stories: got.stories.map(s => ({ ...s, at: earlier(s.at, first.get(s.url) ?? null) })) } : { at: was?.at ?? null, tried: at, no: got.no, stories: was?.stories ?? [] }];
      })));
      return Object.fromEntries(outlets.flatMap(({ id }) => { const c = said.get(id) ?? before[id]; return c ? [[id, c]] : []; }));
    }) ?? before;
  }
  return { waits, told: outlets.flatMap((outlet): Told[] => {
    const c = kept[outlet.id], stories = c?.at && now - Date.parse(c.at) <= OLDEST_COPY ? c.stories.filter(s => s.at === null || now - Date.parse(s.at) <= OLDEST_STORY) : [];
    return stories.length > 0 ? [{ outlet, at: c!.at!, state: c!.no === null && now - Date.parse(c!.at!) < AGAIN ? 'ok' : 'old', stories }] : [];
  }) };
}
/** A story is as old as when it first came out: a new time on it doesn't make it news again. */
const earlier = (a: string | null, b: string | null): string | null => (a !== null && b !== null ? (a < b ? a : b) : a ?? b);
