// GDELT's file of a quarter of an hour (docs/36-intelligence.md): one row for each article, in the format of the Global Knowledge Graph 2.1
// (https://data.gdeltproject.org/documentation/GDELT-Global_Knowledge_Graph_Codebook-V2.1.pdf). It is read while it comes in and never held or
// stored whole. A row's headline is there while the row is looked at, and nowhere after (INT-011).
import { BadRow, plain } from './check.ts';
import type { Drop, ProviderClient } from './client.ts';
import { eachLine, unzipped } from './unzip.ts';

export interface GkgRow { url: string; site: string; title: string; organisations: string[]; themes: string[]; /** -100 to +100, two decimals. */ tone: number | null; words: number | null; /** As the page says; many don't. */ publishedAt: string | null }
export interface GkgFile { rows: number; /** Rows that can't be read. */ bad: number; bytes: number }

/** The columns by their place, from 0: V2.1's order. */
const COLUMN = { id: 0, collection: 2, site: 3, url: 4, themes: 7, organisations: 13, tone: 15, extras: 26 } as const;
const COLUMNS = 27, TAB = 9;
/** No headline is this long: of 505,428 real ones all but one had at most 852 characters. The rules for names would take seconds over such a row. */
const MOST_TITLE = 1000;
const decoder = new TextDecoder();

/** The time of a file's name, "20261231121500", as UTC. */
export const timeOf = (stamp: string): string => {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(stamp), at = m ? `${m[1]!}-${m[2]!}-${m[3]!}T${m[4]!}:${m[5]!}:${m[6]!}.000Z` : '', ms = Date.parse(at);
  if (Number.isNaN(ms) || new Date(ms).toISOString() !== at) throw new BadRow('not a time');
  return at;
};
export const stampOf = (ms: number): string => new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14);

const between = (text: string, tag: string): string | null => {
  const from = text.indexOf(`<${tag}>`), to = from < 0 ? -1 : text.indexOf(`</${tag}>`, from);
  return to < 0 ? null : text.slice(from + tag.length + 2, to);
};
const parts = (text: string): string[] => [...new Set(text.split(';').map(p => p.trim()).filter(Boolean))];
const number = (text: string | undefined): number | null => (text && Number.isFinite(Number(text)) ? Number(text) : null);

/** Null for a row that is not of an English page on the web. */
export function readRow(line: Uint8Array): GkgRow | null {
  const starts = [0];
  for (let at = line.indexOf(TAB); at >= 0; at = line.indexOf(TAB, at + 1)) starts.push(at + 1);
  if (starts.length !== COLUMNS) throw new BadRow('not 27 columns');
  const column = (k: number): string => decoder.decode(line.subarray(starts[k], k + 1 < COLUMNS ? starts[k + 1]! - 1 : line.length));
  // "-T" stands for one that was put into English by a machine.
  if (column(COLUMN.collection) !== '1' || !/^\d{14}-\d+$/.test(column(COLUMN.id))) return null;
  const raw = column(COLUMN.url), url = raw.length <= 1000 && URL.canParse(raw) ? new URL(raw) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) throw new BadRow('not a link');
  url.hash = '';
  const extras = column(COLUMN.extras), title = between(extras, 'PAGE_TITLE') ?? '';
  if (title.length > MOST_TITLE) throw new BadRow('a title that is none');
  const stamp = between(extras, 'PAGE_PRECISEPUBTIMESTAMP'), tone = column(COLUMN.tone).split(','), score = number(tone[0]), words = number(tone[6]);
  let publishedAt: string | null = null;
  try { publishedAt = stamp && timeOf(stamp); } catch { /* the page says something else */ }
  return {
    url: url.href, site: column(COLUMN.site).toLowerCase(), title: plain(title), organisations: parts(column(COLUMN.organisations)), themes: parts(column(COLUMN.themes)),
    tone: score === null || Math.abs(score) > 100 ? null : Math.round(score * 100) / 100, words: words === null ? null : Math.round(words), publishedAt,
  };
}

export class Gdelt {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  /** `keep` says what is wanted of a row; what it gives back is all that is held of the file. */
  async file<T>(stamp: string, keep: (row: GkgRow) => T | null): Promise<{ ok: true; file: GkgFile; kept: T[]; fetchedAt: string } | { ok: false; drop: Drop }> {
    const got = await this.#client.stream('gdelt.gkg', { stamp }, async body => {
      const file: GkgFile = { rows: 0, bad: 0, bytes: 0 }, kept: T[] = [];
      await eachLine(unzipped(body), line => {
        file.bytes += line.length + 1;
        if (!line.length) return;
        file.rows++;
        let row: GkgRow | null;
        try { row = readRow(line); } catch (error) { if (!(error instanceof BadRow)) throw error; file.bad++; return; }
        const wanted = row && keep(row);
        if (wanted) kept.push(wanted);
      });
      // A few rows are always odd. When most are, it is not the format we know.
      if (file.rows === 0 || file.bad * 2 > file.rows) throw new BadRow('not GDELT\'s format');
      return { file, kept };
    }, { mayBeMissing: true });
    return got.ok ? { ok: true, ...got.value, fetchedAt: got.fetchedAt } : got;
  }
}
