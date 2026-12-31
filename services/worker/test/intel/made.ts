// Files made up in GDELT's format, for tests: rows of the Global Knowledge Graph 2.1 in a zip of one file, as GDELT writes it. No row is a real article.
import { env } from 'cloudflare:workers';
import type { Matcher } from '../../src/intel/matcher.ts';

const text = new TextEncoder();
export interface Made { site?: string; path?: string; title?: string; organisations?: string; themes?: string; tone?: string; published?: string; collection?: string; id?: string; /** Letters to make the row as long as a real one. */ filling?: string }
export function gkgLine(stamp: string, k: number, m: Made = {}): string {
  const row = Array<string>(27).fill('');
  row[0] = m.id ?? `${stamp}-${k}`; row[1] = stamp; row[2] = m.collection ?? '1'; row[3] = m.site ?? 'news.example'; row[4] = `https://${m.site ?? 'news.example'}/${m.path ?? `story-${k}`}`;
  row[7] = m.themes ?? 'ECON_STOCKMARKET;TAX_FNCACT;'; row[13] = m.organisations ?? 'alpha example;'; row[15] = m.tone ?? '-1.61596,5.0,3.4,8.4,22.1,2.9,921'; row[17] = m.filling ?? '';
  row[26] = `<PAGE_LINKS>https://news.example/other</PAGE_LINKS>${m.published === undefined ? '' : `<PAGE_PRECISEPUBTIMESTAMP>${m.published}</PAGE_PRECISEPUBTIMESTAMP>`}<PAGE_TITLE>${m.title ?? `Story number ${k}`}</PAGE_TITLE>`;
  return row.join('\t');
}

/** A zip with one packed file, its length in the first header, and the list at the end that every zip has. */
export async function zipOf(name: string, lines: Iterable<string>, over: { flags?: number; size?: number } = {}): Promise<Uint8Array<ArrayBuffer>> {
  const pack = new CompressionStream('deflate-raw'), writer = pack.writable.getWriter();
  let open = 0;
  const packed = new Response(pack.readable).arrayBuffer();
  for (const line of lines) { const bytes = text.encode(`${line}\n`); open += bytes.length; await writer.write(bytes); }
  await writer.close();
  const body = new Uint8Array(await packed), title = text.encode(name), extra = new Uint8Array(28), head = new DataView(new ArrayBuffer(30)), end = new DataView(new ArrayBuffer(22));
  head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, over.flags ?? 0, true); head.setUint16(8, 8, true);
  head.setUint32(18, body.length, true); head.setUint32(22, over.size ?? open, true); head.setUint16(26, title.length, true); head.setUint16(28, extra.length, true);
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
  const central = new Uint8Array(46 + title.length); new DataView(central.buffer).setUint32(0, 0x02014b50, true); central.set(title, 46);
  return new Uint8Array(await new Blob([head.buffer, title, extra, body, central, end.buffer]).arrayBuffer());
}

/** The engine's rows can't be deleted, in tests either: its tables are made again. */
export async function emptied(...others: string[]): Promise<void> {
  const { results } = await env.DB.prepare("SELECT name, sql, type FROM sqlite_master WHERE tbl_name LIKE 'intel_%' AND sql IS NOT NULL").all<{ name: string; sql: string; type: string }>(), of = (type: string): typeof results => results.filter(o => o.type === type);
  await env.DB.batch([...of('table').map(o => env.DB.prepare(`DROP TABLE ${o.name}`)), ...['table', 'index', 'trigger'].flatMap(type => of(type).map(o => env.DB.prepare(o.sql))), ...['raw_fetches', ...others].map(t => env.DB.prepare(`DELETE FROM ${t}`))]);
}

/** Stands in for the rules of packages/core/src/intel: a name is there when the headline has it. */
export const byName = (names: Record<string, string>): Matcher => ({
  match: row => Object.entries(names).filter(([word]) => row.title.includes(word)).map(([word, symbol]) => ({ symbol, confidence: 95, state: 'counts', why: `"${word}" in the headline` })),
  eventOf: title => (title.includes('raises its forecast') ? { type: 'guidance_up', direction: 1 } : { type: null, direction: 0 }),
  titleKey: title => title.toLowerCase(), // words on purpose: the store must not keep them
  signature: () => '0123456789abcdef',
  siteOf: site => ({ owner: site.split('.').slice(-2).join('.'), standing: 2 }),
});
