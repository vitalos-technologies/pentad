// Every night: whether the same money is the same on every screen that shows it, and in the journal (APP-251). The screens are asked here,
// as the app asks them, and what the journal says is added up below by statements of its own: a sum that both took from one function would
// always agree. What is left behind is a row with the numbers of screens and yes or no, and never a figure: the gate of Phase 11 reads that
// row, and its log is public (ADR-013).
import { Hono } from 'hono';
import { parseDecimal } from '@pentad/core/decimal';
import type { Allocation, ClosedPositions, Menu, Performance, Portfolio, PortfolioHistory, Position, ProfitLoss, Scorecard, Today, Trades } from '@pentad/shared/schemas';
import type { App, Env } from '../env.ts';
import { logError, logFault } from '../log.ts';
import { closesOf, latestLine } from '../pipeline/line.ts';
import { closedPositions } from '../routes/closed-positions.ts';
import { menu } from '../routes/menu.ts';
import { allocation, performance, portfolioHistory, profitLoss } from '../routes/money.ts';
import { portfolio } from '../routes/portfolio.ts';
import { position } from '../routes/position.ts';
import { scorecard } from '../routes/scorecard.ts';
import { today } from '../routes/today.ts';
import { trades } from '../routes/trade-ledger.ts';
import { recordJob } from '../run/record.ts';
import { london } from '../run/schedule.ts';
import { theAccount } from '../storage/account.ts';

export const MONEY_STEP = 'money agrees';
/** What the row says. `differs`: the screens of a comparison that did not come out the same. `whole`: a name was held, one had been sold, and all screens spoke of one moment, so that every comparison was made. */
export interface MoneyNote { compared: string[]; differs: string[]; whole: boolean }

const noDesk = () => null; // the stored figures: a broker's prices move between one screen and the next
export const screens = new Hono<App>().get('/today', today).get('/menu', menu).get('/portfolio', portfolio(noDesk)).get('/positions/:symbol', position(noDesk)).get('/scorecard', scorecard)
  .get('/allocation', allocation(noDesk)).get('/profit-loss', profitLoss).get('/portfolio-history', portfolioHistory).get('/performance', performance)
  .get('/trades', trades).get('/closed-positions', closedPositions);
// By itself Hono writes the whole error into the log, and its message can quote what was stored.
screens.onError(error => { throw error; });

/** The money that trades and the broker's bookings moved between two moments, in cents: into the account above zero. */
const MOVED = `SELECT
  (SELECT COALESCE(SUM(CASE o.side WHEN 'sell' THEN f.amount_cents ELSE -f.amount_cents END), 0) FROM fills f JOIN orders o ON o.id = f.order_id
    WHERE o.account_id = ?1 AND (?4 IS NULL OR o.symbol = ?4) AND julianday(f.filled_at) > julianday(?2) AND julianday(f.filled_at) <= julianday(?3)) AS fills,
  (SELECT COALESCE(SUM(amount_cents), 0) FROM external_events
    WHERE account_id = ?1 AND kind IN ('trade', 'dividend', 'fee', 'transfer') AND (?4 IS NULL OR (symbol = ?4 AND kind = 'trade')) AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) > julianday(?2) AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) <= julianday(?3)) AS outside`;
/** What was not a trade between two moments: the cash of each kind, and how often shares came in or went out by themselves. The words of Profit and loss are held against these one by one. */
const BOOKED = `SELECT COALESCE(SUM(CASE kind WHEN 'dividend' THEN amount_cents END), 0) AS income, COALESCE(SUM(CASE kind WHEN 'fee' THEN amount_cents END), 0) AS fees, COALESCE(SUM(CASE kind WHEN 'transfer' THEN amount_cents END), 0) AS paid,
    COALESCE(SUM(kind = 'transfer' AND symbol IS NOT NULL AND COALESCE(detail_json ->> 'change', '0') <> '0'), 0) AS came
  FROM external_events WHERE account_id = ?1 AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) > julianday(?2) AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) <= julianday(?3)`;
/** How many of each name came and went by record between two moments: a quantity as text for a fill, and in whole 1e-9 for a booking. A trade without an amount moves nothing on the screens. */
const COUNTED = `SELECT o.symbol, o.side, f.qty, NULL AS change, 0 AS came FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?1 AND julianday(f.filled_at) > julianday(?2) AND julianday(f.filled_at) <= julianday(?3)
  UNION ALL SELECT symbol, NULL, NULL, detail_json ->> 'change', kind = 'transfer' FROM external_events WHERE account_id = ?1 AND symbol IS NOT NULL AND detail_json ->> 'change' IS NOT NULL AND (kind IN ('split', 'transfer') OR (kind = 'trade' AND amount_cents IS NOT NULL))
    AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) > julianday(?2) AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) <= julianday(?3)`;
/** Every trade there ever was, Pentad's and those made elsewhere, and every fee: the raw rows of screens 30 and 31. */
const TRADED = `SELECT 'fill' AS kind, o.symbol, f.filled_at AS at, CASE o.side WHEN 'sell' THEN f.amount_cents ELSE -f.amount_cents END AS cents FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?1
  UNION ALL SELECT kind, symbol, COALESCE(broker_time, detail_json ->> 'day', created_at), amount_cents FROM external_events WHERE account_id = ?1 AND (kind = 'fee' OR (kind = 'trade' AND symbol IS NOT NULL AND detail_json ->> 'side' IN ('buy', 'sell')))`;
/** Changes with whatever the screens are drawn from. */
const STANDS = `SELECT COALESCE((SELECT id FROM equity_snapshots WHERE account_id = ?1 ORDER BY taken_at DESC LIMIT 1), '') || ' ' || (SELECT COUNT(*) FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?1) || ' ' || (SELECT COUNT(*) FROM external_events WHERE account_id = ?1) AS at`;
const TRIES = 3;
const NEWEST = 'SELECT id, value_cents AS value, cash_cents AS cash, positions_json AS positions FROM equity_snapshots WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1';

/** Null while there are not yet two closes to compare, and when nothing held still. The screens are asked one after the other, so a look during which the account moved says nothing and is made again. */
export async function compareMoney(env: Env, account: string, now: string, ask: Pick<typeof screens, 'request'> = screens): Promise<MoneyNote | null> {
  const stands = (): Promise<string | null> => env.DB.prepare(STANDS).bind(account).first<string>('at');
  for (let k = 1; ; k++) {
    const before = await stands();
    let note: MoneyNote | null = null, failed: { error: unknown } | null = null;
    try { note = await lookOnce(env, account, now, ask); } catch (error) { failed = { error }; }
    if (await stands() === before) { if (failed) throw failed.error; return note; }
    // Neither an agreement nor a fault. A night without a row is missed by the gate, which wants the newest ones.
    if (k === TRIES) { logFault('money agrees', 'the account moved during every look'); return null; }
  }
}

async function lookOnce(env: Env, account: string, now: string, screen: Pick<typeof screens, 'request'>): Promise<MoneyNote | null> {
  const { DB: db } = env, ask = async <T>(path: string): Promise<T> => { const res = await screen.request(path, {}, env); if (!res.ok) throw new Error('a screen did not answer'); return res.json<T>(); };
  const closes = await closesOf(db, account, (await latestLine(db, account))?.startedOn ?? '', london(Date.parse(now)).date), first = closes[0], last = closes.at(-1);
  if (!first || !last || first === last) return null;
  const compared = new Set<string>(), differs = new Set<string>();
  const same = (screens: string[], ok: boolean): void => { for (const s of screens) { compared.add(s); if (!ok) differs.add(s); } };
  const held = JSON.parse(last.positions) as { symbol: string; qty: string; value_cents: number }[], sum = (all: readonly (number | null)[]): number => all.reduce<number>((n, x) => n + (x ?? 0), 0);

  // From close to close. The journal's own sums are of the raw rows.
  const pl = await ask<ProfitLoss>('/profit-loss?range=all'), history = await ask<PortfolioHistory>('/portfolio-history'), earned = (await ask<Performance>('/performance?range=all')).earned, p = pl.parts;
  const moved = async (symbol: string | null): Promise<number> => { const m = (await db.prepare(MOVED).bind(account, new Date(first.at).toISOString(), new Date(last.at).toISOString(), symbol).first<{ fills: number; outside: number }>())!; return m.fills + m.outside; };
  same(['26'], p !== null && p.change_cents === last.value - first.value && p.gain_cents + p.income_cents + p.fees_cents + p.paid_cents + p.not_explained_cents === p.change_cents
    && (p.made_cents === null || p.open_cents === null || p.made_cents + p.open_cents === p.gain_cents) && pl.period?.to_cents === last.value && pl.not_explained.cash_cents === last.cash - first.cash - await moved(null));
  const between = [account, new Date(first.at).toISOString(), new Date(last.at).toISOString()], booked = (await db.prepare(BOOKED).bind(...between).first<{ income: number; fees: number; paid: number; came: number }>())!;
  // Each part by itself: they can add up and still stand under the wrong word. What shares that came in by themselves are worth is not in the journal.
  same(['26'], p !== null && p.income_cents === booked.income && p.fees_cents === booked.fees && (booked.came > 0 || p.paid_cents === booked.paid));
  // After a split what the name cost isn't known (`cost_not_known`), and the two totals are not shown: then there is nothing here to compare, for as long as it lasts.
  if (p !== null && p.made_cents !== null && p.open_cents !== null) same(['26'], sum(pl.names.map(n => n.made_cents)) === p.made_cents && sum(pl.names.map(n => n.open_cents)) === p.open_cents);
  const begunEmpty = first.positions === '[]';
  same(['26'], pl.names.every(n => n.made_cents === null || n.open_cents === null || n.made_cents + n.open_cents === n.gain_cents));
  if (begunEmpty) same(['26'], pl.names.every(n => n.open_cents === null || n.open_cents === 0 || held.some(h => h.symbol === n.symbol)));
  // From nothing held, a name is not explained when the records don't add up to what is held, and only then. A coin's fee can be taken in the coin; what came in by itself may have no price.
  if (begunEmpty) {
    const net = new Map<string, bigint>(), aside = new Set<string>();
    for (const x of (await db.prepare(COUNTED).bind(...between).all<{ symbol: string; side: string | null; qty: string | null; change: string | null; came: number }>()).results) {
      net.set(x.symbol, (net.get(x.symbol) ?? 0n) + (x.qty === null ? BigInt(x.change!) : (x.side === 'sell' ? -1n : 1n) * parseDecimal(x.qty)));
      if (x.came) aside.add(x.symbol);
    }
    for (const n of pl.names) if (!aside.has(n.symbol)) {
      const fits = (net.get(n.symbol) ?? 0n) === parseDecimal(held.find(h => h.symbol === n.symbol)?.qty ?? '0');
      if (fits || !n.symbol.includes('/')) same(['26', '43'], pl.not_explained.names.includes(n.symbol) !== fits);
    }
  }
  // From nothing held, what a name gained is what it is worth and what it brought in, less what it took.
  if (begunEmpty) for (const n of pl.names) if (n.gain_cents !== null && !pl.cost_not_known.includes(n.symbol)) same(['26'], n.gain_cents === (held.find(h => h.symbol === n.symbol)?.value_cents ?? 0) + await moved(n.symbol));
  same(['26', '43'], p !== null && sum(earned.names.map(n => n.gain_cents)) === p.gain_cents && sum(earned.sectors.map(s => s.gain_cents)) === p.gain_cents);
  same(['27'], history.days.find(d => d.date === last.date)?.value_cents === last.value && history.day?.value_cents === last.value && history.day.cash_cents === last.cash && sum(history.day.holdings.map(h => h.value_cents)) + last.cash === last.value
    && closes.every(c => history.days.find(d => d.date === c.date)?.value_cents === c.value));

  // Trade by trade, over every page.
  const pages = async <T>(path: string): Promise<T[]> => { const all: T[] = []; for (let next: string | null = ''; next !== null;) { const page: { items: T[]; next: string | null } = await ask(next === '' ? path : `${path}?before=${encodeURIComponent(next)}`); all.push(...page.items); next = page.next; } return all; };
  const raw = (await db.prepare(TRADED).bind(account).all<{ kind: string; symbol: string | null; at: string; cents: number | null }>()).results, ledger = await pages<Trades['items'][number]>('/trades'), over = await pages<ClosedPositions['items'][number]>('/closed-positions');
  const signed = (r: Trades['items'][number]): number => ((r.kind === 'fee' ? r.returned : r.side === 'sell') ? 1 : -1) * (r.amount_cents ?? 0);
  for (const fee of [true, false]) same(['30'], ledger.filter(r => (r.kind === 'fee') === fee).length === raw.filter(r => (r.kind === 'fee') === fee).length && sum(ledger.filter(r => (r.kind === 'fee') === fee).map(signed)) === sum(raw.filter(r => (r.kind === 'fee') === fee).map(r => r.cents)));
  // What was sold less what was bought, from the first buy to the last sale of each time.
  same(['31'], over.every(c => c.sold_cents - c.bought_cents === sum(raw.filter(r => r.kind !== 'fee' && r.symbol === c.name.symbol && (c.from === null || Date.parse(r.at) >= Date.parse(c.from)) && Date.parse(r.at) <= Date.parse(c.at)).map(r => r.cents))));
  // From nothing held to nothing held, the times that are over made what the name made.
  if (begunEmpty) for (const n of pl.names) if (n.made_cents !== null && !held.some(h => h.symbol === n.symbol)) {
    const its = over.filter(c => c.name.symbol === n.symbol && Date.parse(c.at) > Date.parse(first.at) && Date.parse(c.at) <= Date.parse(last.at));
    same(['26', '31'], its.length > 0 && sum(its.map(c => c.gain_cents)) === n.made_cents);
  }

  // Of the newest stored moment.
  const newest = (await db.prepare(NEWEST).bind(account).first<{ id: string; value: number; cash: number; positions: string }>())!, shares = JSON.parse(newest.positions) as { symbol: string; value_cents: number }[];
  const [front, side, folio, split, card] = [await ask<Today>('/today'), await ask<Menu>('/menu'), await ask<Portfolio>('/portfolio'), await ask<Allocation>('/allocation'), await ask<Scorecard>('/scorecard?range=all')];
  same(['01'], front.portfolio.value_cents === newest.value); same(['02'], side.value_cents === newest.value);
  same(['03'], folio.value_cents === newest.value && folio.cash_cents === newest.cash && sum(folio.holdings.map(h => h.value_cents)) === newest.value - newest.cash);
  same(['01', '03'], JSON.stringify(front.portfolio.last_day) === JSON.stringify(folio.last_day));
  same(['25'], split.total_cents === newest.value && split.cash?.value_cents === newest.cash && sum(split.classes.map(c => c.value_cents)) === newest.value - newest.cash && sum(split.sectors.map(c => c.value_cents)) === newest.value - newest.cash);
  // On a segment's first evening the newest line may still be the one from before it, and the Scorecard then shows none.
  if (card.pentad_bps !== null) same(['01', '03', '20'], card.pentad_bps === front.portfolio.since_start_bps && card.pentad_bps === folio.since_start_bps);
  const later = (await db.prepare('SELECT COUNT(*) AS n FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ? AND julianday(f.filled_at) > julianday(?)').bind(account, last.at).first<number>('n'))!;
  const oneMoment = newest.id === last.id && later === 0;
  for (const h of shares) {
    const own = await ask<Position>(`/positions/${encodeURIComponent(h.symbol)}`), row = split.names.find(n => n.symbol === h.symbol);
    same(['03', '04', '25'], own.value_cents === h.value_cents && folio.holdings.find(x => x.symbol === h.symbol)?.value_cents === h.value_cents && row?.value_cents === h.value_cents && row.weight_bps === own.weight_bps);
    if (oneMoment && begunEmpty) same(['04', '26'], own.return_cents === (pl.names.find(n => n.symbol === h.symbol)?.open_cents ?? null));
  }
  return { compared: [...compared].sort(), differs: [...differs].sort(), whole: oneMoment && begunEmpty && booked.came === 0 && shares.length > 0 && pl.names.some(n => n.made_cents !== null && n.made_cents !== 0) };
}

/** Writes how it came out, once a night. A look that could not be made is no agreement. */
export async function checkMoney(env: Env, now: string, ask: Pick<typeof screens, 'request'> = screens): Promise<void> {
  const account = await theAccount(env.DB);
  if (account === null) return;
  let note: MoneyNote | null = null, failed = false;
  try { note = await compareMoney(env, account, now, ask); } catch (error) { failed = true; logError('money agrees', error); }
  if (!note && !failed) return;
  const id = `money-agrees-${london(Date.parse(now)).date}`;
  await recordJob(env.DB, { id, runId: id, step: MONEY_STEP, startedAt: now, finishedAt: now, ok: note !== null && note.differs.length === 0, items: note?.compared.length ?? 0, dropped: 0, costMicroUsd: 0, note: note && JSON.stringify(note) });
}
