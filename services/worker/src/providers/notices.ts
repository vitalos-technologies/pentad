// The feeds of official bodies (INT-071, ADR-045, docs/36-intelligence.md section 2). What comes is a stranger's text: of each notice its title, its first lines, its
// link and its time are taken as plain text, and nothing else of the feed is read. It knows the two kinds of feed there are, RSS and Atom.
import { BadRow, clip, entities, orNull, plain, time } from './check.ts';
import type { Got, ProviderClient } from './client.ts';
import type { Endpoint } from './endpoints.ts';

/** As the office gives it. `at`: when it came out or was last changed, null when the feed doesn't say or nobody can read it. */
export interface Notice { title: string; url: string; summary: string | null; at: string | null }

const MOST_BYTES = 1024 * 1024, MOST_ITEMS = 30, LONGEST_TITLE = 250, LONGEST_SUMMARY = 700, LONGEST_LINK = 1000, MINUTE = 60_000;

/** What is between a tag's two ends. Found by looking along the text once: a pattern could be made to look for ever. */
function inside(item: string, name: string): string | null {
  for (let at = item.indexOf(`<${name}`); at !== -1; at = item.indexOf(`<${name}`, at + 1)) {
    if (!/[\s>/]/.test(item[at + name.length + 1] ?? '')) continue;
    const from = item.indexOf('>', at) + 1;
    if (from === 0 || item[from - 2] === '/') return null;
    const to = item.indexOf(`</${name}>`, from);
    if (to === -1) return null;
    const text = item.slice(from, Math.min(to, from + 5000)).trim();
    // Markup that is written as text ("&lt;p&gt;") is markup here too.
    return text.startsWith('<![CDATA[') ? text.slice(9).split(']]>')[0]! : name === 'content' ? text : entities(text);
  }
  return null;
}
function words(v: string | null, max: number): string {
  // No character that isn't seen but could hide or turn round what is.
  const text = plain(v ?? '').replace(/[<>]/g, ' ').replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(text) || text.includes('\uFFFD')) throw new BadRow('no words');
  return clip(text, max);
}
/** Its own page, by https, at the office itself. Atom has it in the tag. */
function linkOf(item: string, hosts: readonly string[]): string {
  const tag = [...item.slice(0, 20_000).matchAll(/<link\b([^<>]{0,1500})>/g)].map(m => m[1]!).find(a => /\bhref=/.test(a) && !/\brel=["'](?!alternate)/.test(a)), text = (tag ? entities(/\bhref=["']([^"']*)["']/.exec(tag)?.[1] ?? '') : inside(item, 'link') ?? '').trim();
  if (text.length > LONGEST_LINK || !URL.canParse(text)) throw new BadRow('not a link');
  const url = new URL(text), { hostname, port, username, password } = url;
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || port || username || password || !hosts.some(h => hostname === h || hostname.endsWith(`.${h}`))) throw new BadRow('not a page of the office');
  return url.href;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], ZONES: Record<string, string> = { GMT: 'Z', UTC: 'Z', UT: 'Z', Z: 'Z', EST: '-05:00', EDT: '-04:00' };
/** "Mon, 28 Dec 2026 21:42:00 +0000", with a zone's letters, or as 2026-12-28T21:42:00Z. A clock there may run a little fast; a notice from later than that has no time. */
function timeOf(v: string | null, now: number): string | null {
  const text = (v ?? '').trim(), m = /^(?:[A-Za-z]{3}, )?(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d\d:\d\d)(:\d\d)? (GMT|UTC|UT|Z|EST|EDT|[+-]\d\d:?\d\d)$/.exec(text);
  const at = orNull(() => time(m ? `${m[3]!}-${String(MONTHS.indexOf(m[2]!) + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}T${m[4]!}${m[5] ?? ':00'}${ZONES[m[6]!] ?? `${m[6]!.slice(0, 3)}:${m[6]!.slice(-2)}`}` : text));
  if (at === null || Date.parse(at) > now + 10 * MINUTE) return null;
  return at > new Date(now).toISOString() ? new Date(now).toISOString() : at;
}

/** The first notices of a feed, each page once. One that can't be read is left out; a feed without one that can is no feed. */
export function noticesIn(xml: string, hosts: readonly string[], now: number): Notice[] {
  // A feed needs none, and with one it could bring in words of its own.
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml)) throw new BadRow('a feed with a DOCTYPE');
  const notices = new Map<string, Notice>(), tag = xml.includes('<entry') ? 'entry' : 'item';
  for (let n = 0, at = xml.indexOf(`<${tag}`); n < MOST_ITEMS && at !== -1; at = xml.indexOf(`<${tag}`, at + 1)) {
    if (!/[\s>]/.test(xml[at + tag.length + 1] ?? '')) continue;
    const end = xml.indexOf(`</${tag}>`, at);
    if (end === -1) break;
    const item = xml.slice(at, end);
    n++; at = end;
    const notice = orNull((): Notice => {
      const title = words(inside(item, 'title'), LONGEST_TITLE), summary = orNull(() => words(inside(item, 'description') ?? inside(item, 'summary') ?? inside(item, 'content'), LONGEST_SUMMARY));
      return { title, url: linkOf(item, hosts), summary: summary === title ? null : summary, at: timeOf(inside(item, 'pubDate') ?? inside(item, 'dc:date') ?? inside(item, 'published') ?? inside(item, 'updated'), now) };
    });
    if (notice && !notices.has(notice.url)) notices.set(notice.url, notice);
  }
  if (notices.size === 0) throw new BadRow('no notice in it');
  return [...notices.values()];
}

/** The beginning of it, up to a megabyte; the rest isn't fetched. */
async function beginning(body: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = '', size = 0;
  for await (const piece of body) {
    text += decoder.decode(piece.subarray(0, MOST_BYTES - size), { stream: true });
    size += piece.length;
    if (size >= MOST_BYTES) break; // leaving the loop ends the download
  }
  return text;
}
export const readNotices = (client: ProviderClient, endpoint: Endpoint, hosts: readonly string[], now: number): Promise<Got<{ value: Notice[] }>> => client.stream(endpoint, {}, async body => noticesIn(await beginning(body), hosts, now));
