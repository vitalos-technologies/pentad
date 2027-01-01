// An outlet's own public feed, for the news page alone (DAT-062, ADR-040). What comes is a stranger's text: of each story its headline, its
// link and its time are taken, and nothing else of the feed is read, kept or passed on, no summary and no picture's address.
import { BadRow, clip, orNull, time } from './check.ts';
import { ProviderClient, type ClientOptions } from './client.ts';
import { beginning } from './news-now.ts';
import type { Env } from '../env.ts';

/** As the outlet gives it. `at`: when it says that the story came out, null when it doesn't say or nobody can read it. */
export interface FeedStory { title: string; url: string; at: string | null }

const MOST_ITEMS = 30, LONGEST_TITLE = 200, LONGEST_LINK = 1000, MINUTE = 60_000;
/** For one outlet, a second try included; each try has half of it. Somebody is waiting for the page. */
const PATIENCE_MS = 4000;

/** The five of XML, and those by number. Any other stays as it was written. */
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decoded = (v: string): string => v.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (_, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
  if (name) return NAMED[name.toLowerCase()]!;
  const code = dec ? Number(dec) : parseInt(hex!, 16);
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
});
/** What is between a tag's two ends, as the feed means it. Found by looking along the text once: a pattern could be made to look for ever. */
function inside(item: string, name: string): string | null {
  for (let at = item.indexOf(`<${name}`); at !== -1; at = item.indexOf(`<${name}`, at + 1)) {
    if (!/[\s>]/.test(item[at + name.length + 1] ?? '')) continue;
    const from = item.indexOf('>', at) + 1, to = item.indexOf(`</${name}>`, from);
    if (from === 0 || to === -1) return null;
    const text = item.slice(from, Math.min(to, from + 5000)).trim();
    return text.startsWith('<![CDATA[') ? text.slice(9).split(']]>')[0]! : decoded(text);
  }
  return null;
}
/** A headline as plain text: no markup, and no character that isn't seen but could hide or turn round what is. */
function words(v: string | null): string {
  const plain = decoded((v ?? '').replace(/<[^<>]*>/g, ' ')).replace(/[<>]/g, ' ').replace(/\p{Cf}|[\u{FE00}-\u{FE0F}]|[\u{E0100}-\u{E01EF}]/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(plain) || plain.includes('\uFFFD')) throw new BadRow('no headline');
  return clip(plain, LONGEST_TITLE);
}
/** Its own page, by https, at the outlet itself. */
function linkAt(v: string | null, hosts: readonly string[]): string {
  const text = (v ?? '').trim();
  if (text.length > LONGEST_LINK || !URL.canParse(text)) throw new BadRow('not a link');
  const url = new URL(text), { hostname, port, username, password } = url;
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || port || username || password || !hosts.some(h => hostname === h || hostname.endsWith(`.${h}`))) throw new BadRow('not a page of the outlet');
  return url.href;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The zones that a feed may name, by the standard it is written in (RFC 822). */
const ZONES: Record<string, string> = { GMT: 'Z', UTC: 'Z', UT: 'Z', Z: 'Z', EST: '-05:00', EDT: '-04:00', CST: '-06:00', CDT: '-05:00', MST: '-07:00', MDT: '-06:00', PST: '-08:00', PDT: '-07:00' };
/** "Mon, 28 Dec 2026 21:42:00 +0000", or as 2026-12-28T21:42:00Z. A clock there may run a little fast; a story from later than that has no time. */
function timeOf(v: string | null, now: number): string | null {
  const text = (v ?? '').trim(), m = /^(?:[A-Za-z]{3}, )?(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d\d:\d\d)(:\d\d)? ([A-Z]{1,3}|[+-]\d\d:?\d\d)$/.exec(text);
  const zone = m && (ZONES[m[6]!] ?? `${m[6]!.slice(0, 3)}:${m[6]!.slice(-2)}`), month = m ? MONTHS.indexOf(m[2]!) + 1 : 0;
  const at = orNull(() => time(m ? `${m[3]!}-${String(month).padStart(2, '0')}-${m[1]!.padStart(2, '0')}T${m[4]!}${m[5] ?? ':00'}${zone!}` : text));
  if (at === null || Date.parse(at) > now + 10 * MINUTE) return null;
  return at > new Date(now).toISOString() ? new Date(now).toISOString() : at;
}

/** The first stories of a feed, in its own order, each page once. A story that can't be read is left out; a feed without one that can is no feed. */
export function storiesIn(xml: string, hosts: readonly string[], now: number): FeedStory[] {
  // A feed needs none, and with one it could bring in words of its own.
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml)) throw new BadRow('a feed with a DOCTYPE');
  const stories = new Map<string, FeedStory>();
  for (let n = 0, at = xml.indexOf('<item'); n < MOST_ITEMS && at !== -1; at = xml.indexOf('<item', at + 1)) {
    if (!/[\s>]/.test(xml[at + 5] ?? '')) continue; // RSS 1.0 has a list of its <items> as well
    const end = xml.indexOf('</item>', at);
    if (end === -1) break;
    const item = xml.slice(at, end);
    n++; at = end;
    const story = orNull(() => ({ title: words(inside(item, 'title')), url: linkAt(inside(item, 'link'), hosts), at: timeOf(inside(item, 'pubDate') ?? inside(item, 'dc:date'), now) }));
    if (story && !stories.has(story.url)) stories.set(story.url, story);
  }
  if (stories.size === 0) throw new BadRow('no story in it');
  return [...stories.values()];
}

/** `refused`: it sent us away. `unreadable`: what came is no feed, or an empty one. `silent`: nothing came in time. */
export type NoFeed = 'refused' | 'unreadable' | 'silent';
/** A client of its own for each: one outlet that refuses us, or asks us to wait, says nothing of the others. */
export async function askOutlet(env: Env, outlet: { id: string; hosts: readonly string[] }, options: ClientOptions, now: number): Promise<{ stories: FeedStory[] } | { no: NoFeed }> {
  const got = await new ProviderClient(env, { patienceMs: PATIENCE_MS, ...options }).stream('feeds.outlet', { outlet: outlet.id }, async body => storiesIn(await beginning(body), outlet.hosts, now));
  return got.ok ? { stories: got.value } : { no: got.drop.reason === 'refused' || got.drop.reason === 'unreadable' ? got.drop.reason : 'silent' };
}
