// Invented rows for the tests of the engine's answers and alerts: companies, people, sites and figures that don't exist.
export const NOW = '2026-12-30T14:20:00.000Z';
const HOUR = 3_600_000;
export const ago = (hours: number, from = NOW): string => new Date(Date.parse(from) - hours * HOUR).toISOString();

type Row = Record<string, string | number | null>;
/** Rows of one table that have the same columns. */
export const put = async (db: D1Database, table: string, ...rows: Row[]): Promise<void> => {
  const columns = Object.keys(rows[0]!);
  await db.batch(rows.map(r => db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).bind(...columns.map(c => r[c]!))));
};

let n = 0;
const id = (kind: string): string => `${kind}-${String(++n).padStart(4, '0')}`;
export const member = (symbol: string, name: string, sector: string | null, over: Row = {}): Row => ({ id: symbol, universe_version: 'v', symbol, name, asset_class: symbol.includes('/') ? 'crypto' : 'us_equity', grp: symbol.includes('/') ? 'crypto' : 'us', sector, rank: ++n, qty_step: '1', valid_from: '2026-01-01', valid_to: null, ...over });
export const reading = (subject: string, name: string, value: number | null, hours: number, over: Row = {}): Row => ({
  id: id('r'), subject, reading: name, value, level: null, direction: value === null ? null : 'stable', freshness: value === null ? 'unavailable' : 'live', why: value === null ? '2 stories, and 3 are needed.' : null, parts: '[{"label":"Stories","value":"6"}]', evidence: '[]',
  sum_version: 'intel-1', as_of: ago(hours), created_at: ago(hours), ...over,
});
export const story = (symbol: string, hours: number, over: Row = {}): Row => ({ id: id('s'), symbol, event_type: null, direction: null, articles: 1, sites: 1, best_standing: 1, tone: 0, lead_url: 'https://news.example/a', lead_site: 'news.example', first_seen: ago(hours + 1), last_seen: ago(hours), updated_at: ago(hours), ...over });
export const event = (symbol: string, type: string, direction: number, hours: number, over: Row = {}): Row => ({ id: id('e'), symbol, type, direction, weight: 2, lasts_days: 30, confidence: 95, standing: 'confirmed', source: 'sec', ref: id('ref'), url: 'https://www.sec.gov/invented', detail: null, announced_at: ago(hours), fetched_at: ago(hours), ...over });
/** One line of a form. `accession` and the person make lines one trade. */
export const trade = (symbol: string, kind: string, qty: string, cents: number | null, hours: number, over: Row = {}): Row => ({
  id: id('i'), symbol, accession: id('a'), person_key: 'p1', person: 'Quillon Marsh', role: 'ceo', title: 'CEO', kind, code: 'X', planned: 0, qty, price: null, value_cents: cents, held_after: null, traded_on: ago(hours + 24).slice(0, 10), filed_at: ago(hours), url: 'https://www.sec.gov/invented-form', raw_id: null, fetched_at: ago(hours), ...over,
});
export const finding = (kind: 'risk' | 'opportunity', subject: string, level: string, hours: number, over: Row = {}, body: object = {}): Row => ({
  id: id('f'), kind, subject, level, strength: 60, opened_at: ago(hours), changed_at: ago(hours), closed_at: null, closed_why: null,
  body: JSON.stringify({ changed: 'New: a regulator or a court is involved.', matters: 'Such cases can last for months.', triggers: ['A regulator or a court is involved'], evidence: [], against: ['No filing confirms it.'], ahead: [], risks: [], ends: 'When none of these is so for a day.', ...body }), ...over,
});
export const macro = (series: string, title: string, state: 'due' | 'out' | 'news', hours: number, over: Row = {}): Row => ({ id: id('m'), series, period: 'November', value: null, unit: null, title, state, source: 'bls', url: 'https://www.bls.gov/schedule/', at: ago(hours), fetched_at: ago(48), ...over });
export const tried = (source: string, ok: 0 | 1, hours: number, over: Row = {}): Row => ({ id: id('t'), source, slot: ago(hours), ok, items: ok ? 10 : 0, kept: ok ? 4 : 0, bytes: 100, newest_at: null, note: null, started_at: ago(hours), finished_at: ago(hours), ...over });
export const snapshot = (account: string, held: Record<string, number>, over: Row = {}): Row => {
  const cents = Object.values(held).reduce((a, b) => a + b, 0);
  return { id: id('q'), account_id: account, taken_at: ago(1), session_date: null, reason: 'run', value_cents: 10_000_000, cash_cents: 10_000_000 - cents, invested_cents: cents, benchmark_cents: null, positions_json: JSON.stringify(Object.entries(held).map(([symbol, value_cents]) => ({ symbol, qty: '10', price: null, value_cents }))), created_at: ago(1), ...over };
};
const STATEMENT = { kind: 'fact', text: 'It raised its forecast for the year.', items: [{ label: 'Forecast raised, 29 Dec', source: 'SEC EDGAR', url: 'https://www.sec.gov/invented' }] };
export const report = (subject: string, hours: number, over: Row = {}): Row => ({
  id: id('w'), subject, sheet_hash: id('h'), sheet_key: 'k', model: 'model', prompt_version: 'p', outcome: 'ok', body: JSON.stringify({ summary: [STATEMENT], changed: [], matters: [], bull: [], bear: [], risks: [], ahead: [], reaction: [], against: [], portfolio: [], watch: [], gaps: [] }),
  kept: 1, dropped: 2, cost_micro_usd: 4000, as_of: ago(hours), created_at: ago(hours), ...over,
});
export const bar = (symbol: string, day: string, close: string, over: Row = {}): Row => ({ symbol, session_date: day, open: close, high: close, low: close, close, volume: '1000', price_source: symbol.includes('/') ? 'alpaca_us' : 'iex', raw_id: null, fetched_at: `${day}T23:59:00.000Z`, ...over });
