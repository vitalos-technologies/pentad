// SEC EDGAR for the Intelligence Engine (docs/36-intelligence.md section 1): which filings are new, and what stands in them. The evening run has its
// own reader (sec.ts) and never opens a filing.
import { BadRow, date, isObject, orNull, rowsOf, time } from './check.ts';
import type { Drop, Got, ProviderClient } from './client.ts';
import { itemsOf } from './sec.ts';
import { fromNewYork } from './zones.ts';

export type Wanted = '4' | '8-K' | '6-K';
/** `items`: an 8-K's event numbers, "2.02,9.01". Null when they are not known, and for the other forms. */
export interface Found { cik: string; accession: string; form: Wanted; amended: boolean; filedAt: string | null; items: string | null }
export interface Document { type: string; text: string; /** It was longer than is ever read. */ cut: boolean }
export interface Submission { filedAt: string; documents: Document[] }

const ACCESSION = /^\d{10}-\d{2}-\d{6}$/;
/** SEC's names for the three, each also as an amended one. */
const formOf = (v: unknown): { form: Wanted; amended: boolean } | null => {
  const m = typeof v === 'string' ? /^(?:(4)|(8-K)(?:12B|12G3|15D5)?|(6-K))(\/A)?$/.exec(v) : null;
  return m && { form: (m[1] ?? m[2] ?? m[3]) as Wanted, amended: m[4] !== undefined };
};
const placeOf = (day: string): { year: string; quarter: string } => ({ year: day.slice(0, 4), quarter: `QTR${Math.ceil(Number(day.slice(5, 7)) / 3)}` });

/** The most that is read of one document, and of a filing with all it holds. Characters. */
const MOST_DOCUMENT = 1_000_000, MOST_READ = 12_000_000;
/** What comes after a filing's own pages: figures for machines and pictures. */
const MACHINES = /^(?:GRAPHIC|ZIP|XML|EXCEL|JSON|PDF|EX-10[0-9])/i;

export class Edgar {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  /** The days of this quarter that have a list of filings. Asked first, because SEC refuses a list that isn't there as it refuses a stranger. */
  async listedDays(day: string): Promise<Got<{ days: Set<string> }>> {
    const got = await this.#client.get('sec.index_days', placeOf(day));
    if (!got.ok) return got;
    const items = isObject(got.json) && isObject(got.json.directory) ? got.json.directory.item : null;
    const names = (Array.isArray(items) ? items : []).flatMap(i => (isObject(i) && typeof i.name === 'string' ? [/^master\.(\d{4})(\d\d)(\d\d)\.idx$/.exec(i.name)] : []));
    return { ...got, days: new Set(names.flatMap(m => (m ? [`${m[1]!}-${m[2]!}-${m[3]!}`] : []))) };
  }

  /** Everything the companies asked for filed on one day, from SEC's list of that day. `total` is all it lists, so that an empty file is noticed. */
  async filedOn(day: string, ciks: ReadonlySet<string>): Promise<Got<{ found: Found[]; total: number }>> {
    const got = await this.#client.text('sec.index', { ...placeOf(day), day: day.replaceAll('-', '') });
    if (!got.ok) return got;
    const found = new Map<string, Found>();
    let total = 0;
    // CIK|Company Name|Form Type|Date Filed|File Name
    for (const line of got.text.split('\n')) {
      const m = /^(\d{1,10})\|[^|]*\|([^|]+)\|[\d-]+\|edgar\/data\/\d+\/(\d{10}-\d{2}-\d{6})\.txt\s*$/.exec(line);
      if (!m) continue;
      total++;
      const cik = m[1]!.padStart(10, '0'), form = formOf(m[2]!.trim());
      if (form && ciks.has(cik)) found.set(`${cik} ${m[3]!}`, { cik, accession: m[3]!, ...form, filedAt: null, items: null });
    }
    return { ...got, found: [...found.values()], total };
  }

  /** What one company filed since `since`, by its own list. */
  async recent(cik: string, since: string): Promise<Got<{ found: Found[]; bad: number }>> {
    const got = await this.#client.get('sec.recent', { cik });
    if (!got.ok) return got;
    const recent = isObject(got.json) && isObject(got.json.filings) ? got.json.filings.recent : null;
    if (!isObject(recent) || !Array.isArray(recent.form)) return { ...got, found: [], bad: 1 };
    const at = (name: string, k: number): unknown => { const column = recent[name]; return Array.isArray(column) ? column[k] : undefined; };
    const { rows, bad } = rowsOf(recent.form.map((_: unknown, k) => k), (k): Found | null => {
      const n = k as number, form = formOf((recent.form as unknown[])[n]);
      if (!form || (orNull(() => date(at('filingDate', n))) ?? '9999') < since) return null;
      const accession = at('accessionNumber', n);
      if (typeof accession !== 'string' || !ACCESSION.test(accession)) throw new BadRow('not a filing number');
      const said = orNull(() => time(at('acceptanceDateTime', n)));
      return { cik, accession, ...form, filedAt: said && said > got.fetchedAt ? got.fetchedAt : said, items: form.form === '8-K' ? itemsOf(at('items', n)) : null };
    });
    return { ...got, found: rows.filter(r => r !== null), bad };
  }

  /** A filing's first document, and its first exhibit 99 when it has one. Reading stops there: what follows can be many times as long. */
  async filing({ cik, accession, form }: Pick<Found, 'cik' | 'accession' | 'form'>): Promise<{ ok: true; value: Submission; fetchedAt: string } | { ok: false; drop: Drop }> {
    return this.#client.stream('sec.filing', { cik: String(Number(cik)), accession }, async body => readSubmission(body, form !== '4'), { mayBeRefused: true });
  }
}

/** SEC's complete submission file: a header, then each document between <DOCUMENT> and </DOCUMENT>. */
export async function readSubmission(body: ReadableStream<Uint8Array>, exhibit: boolean): Promise<Submission> {
  const reader = body.getReader(), decoder = new TextDecoder(), documents: Document[] = [];
  let held = '', header = '', open: Document | null = null, read = 0, over = false;
  const enough = (): boolean => documents.length > 0 && (!exhibit || documents.some(d => d.type.startsWith('EX-99')));
  const add = (piece: string): void => { if (!open) return; const room = MOST_DOCUMENT - open.text.length; open.text += piece.slice(0, room); if (piece.length > room) open.cut = true; };
  /** Works through what is held. True when there is nothing more to want. */
  const go = (): boolean => {
    for (;;) {
      if (!open) {
        const from = held.indexOf('<DOCUMENT>'), text = from < 0 ? -1 : held.indexOf('<TEXT>', from);
        if (text < 0) { if (held.length > 500_000) throw new BadRow('not a submission'); return false; }
        header ||= held.slice(0, from);
        const type = /<TYPE>([^\r\n<]+)/.exec(held.slice(from, text))?.[1]?.trim() ?? '';
        if (documents.length && MACHINES.test(type)) return true;
        open = { type, text: '', cut: false };
        held = held.slice(text + 6);
      }
      const end = held.indexOf('</DOCUMENT>');
      if (end < 0) { add(held.slice(0, -11)); held = held.slice(-11); return false; }
      add(held.slice(0, end));
      open.text = open.text.replace(/<\/TEXT>\s*$/, '');
      held = held.slice(end + 11);
      if (!documents.length || open.type.startsWith('EX-99')) documents.push(open);
      open = null;
      if (enough()) return true;
    }
  };
  try {
    while (!over) {
      const { done, value } = await reader.read();
      if (done) break;
      const piece = decoder.decode(value, { stream: true });
      held += piece; read += piece.length;
      over = go() || read > MOST_READ;
    }
  } finally { await reader.cancel().catch(() => undefined); }
  const m = /<ACCEPTANCE-DATETIME>(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/.exec(header);
  if (!m || !documents.length) throw new BadRow('not a submission');
  return { filedAt: fromNewYork(`${m[1]!}-${m[2]!}-${m[3]!}`, `${m[4]!}:${m[5]!}`), documents };
}
