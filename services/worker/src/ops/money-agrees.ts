// Every night: whether the same money is the same on every screen that shows it, and in the journal (APP-251). The screens are asked here,
// as the app asks them, and what the journal says is added up below by statements of its own: a sum that both took from one function would
// always agree. What is left behind is a row with the numbers of screens and yes or no, and never a figure: the gate of Phase 11 reads that
// row, and its log is public (ADR-013).
import { Hono } from 'hono';
import type { Allocation, Menu, Performance, Portfolio, PortfolioHistory, Position, ProfitLoss, Scorecard, Today } from '@pentad/shared/schemas';
import type { App, Env } from '../env.ts';
import { logError } from '../log.ts';
import { closesOf, latestLine } from '../pipeline/line.ts';
import { menu } from '../routes/menu.ts';
import { allocation, performance, portfolioHistory, profitLoss } from '../routes/money.ts';
import { portfolio } from '../routes/portfolio.ts';
import { position } from '../routes/position.ts';
import { scorecard } from '../routes/scorecard.ts';
import { today } from '../routes/today.ts';
import { recordJob } from '../run/record.ts';
import { london } from '../run/schedule.ts';
import { theAccount } from '../storage/account.ts';

export const MONEY_STEP = 'money agrees';
/** What the row says. `differs`: the screens of a comparison that did not come out the same. `whole`: a name was held, one had been sold, and all screens spoke of one moment, so that every comparison was made. */
export interface MoneyNote { compared: string[]; differs: string[]; whole: boolean }

const noDesk = () => null; // the stored figures: a broker's prices move between one screen and the next
const app = new Hono<App>().get('/today', today).get('/menu', menu).get('/portfolio', portfolio(noDesk)).get('/positions/:symbol', position(noDesk)).get('/scorecard', scorecard)
  .get('/allocation', allocation(noDesk)).get('/profit-loss', profitLoss).get('/portfolio-history', portfolioHistory).get('/performance', performance);
// By itself Hono writes the whole error into the log, and its message can quote what was stored.
app.onError(error => { throw error; });

/** The money that trades and the broker's bookings moved between two moments, in cents: into the account above zero. */
const MOVED = `SELECT
  (SELECT COALESCE(SUM(CASE o.side WHEN 'sell' THEN f.amount_cents ELSE -f.amount_cents END), 0) FROM fills f JOIN orders o ON o.id = f.order_id
    WHERE o.account_id = ?1 AND (?4 IS NULL OR o.symbol = ?4) AND julianday(f.filled_at) > julianday(?2) AND julianday(f.filled_at) <= julianday(?3)) AS fills,
  (SELECT COALESCE(SUM(amount_cents), 0) FROM external_events
    WHERE account_id = ?1 AND kind IN ('trade', 'dividend', 'fee', 'transfer') AND (?4 IS NULL OR (symbol = ?4 AND kind = 'trade')) AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) > julianday(?2) AND julianday(COALESCE(broker_time, detail_json ->> 'day', created_at)) <= julianday(?3)) AS outside`;
const NEWEST = 'SELECT id, value_cents AS value, cash_cents AS cash, positions_json AS positions FROM equity_snapshots WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1';

/** Null while there is no account, or not yet two closes to compare. */
export async function compareMoney(env: Env, account: string, now: string): Promise<MoneyNote | null> {
  const { DB: db } = env, ask = async <T>(path: string): Promise<T> => { const res = await app.request(path, {}, env); if (!res.ok) throw new Error('a screen did not answer'); return res.json<T>(); };
  const closes = await closesOf(db, account, (await latestLine(db, account))?.startedOn ?? '', london(Date.parse(now)).date), first = closes[0], last = closes.at(-1);
  if (!first || !last || first === last) return null;
  const compared = new Set<string>(), differs = new Set<string>();
  const same = (screens: string[], ok: boolean): void => { for (const s of screens) { compared.add(s); if (!ok) differs.add(s); } };
  const held = JSON.parse(last.positions) as { symbol: string; value_cents: number }[], sum = (all: readonly (number | null)[]): number => all.reduce<number>((n, x) => n + (x ?? 0), 0);

  // From close to close. The journal's own sums are of the raw rows.
  const pl = await ask<ProfitLoss>('/profit-loss?range=all'), history = await ask<PortfolioHistory>('/portfolio-history'), earned = (await ask<Performance>('/performance?range=all')).earned, p = pl.parts;
  const moved = async (symbol: string | null): Promise<number> => { const m = (await db.prepare(MOVED).bind(account, new Date(first.at).toISOString(), new Date(last.at).toISOString(), symbol).first<{ fills: number; outside: number }>())!; return m.fills + m.outside; };
  same(['26'], p !== null && p.change_cents === last.value - first.value && p.gain_cents + p.income_cents + p.fees_cents + p.paid_cents + p.not_explained_cents === p.change_cents
    && (p.made_cents === null || p.open_cents === null || p.made_cents + p.open_cents === p.gain_cents) && pl.period?.to_cents === last.value && pl.not_explained.cash_cents === last.cash - first.cash - await moved(null));
  const begunEmpty = first.positions === '[]';
  // From nothing held, what a name gained is what it is worth and what it brought in, less what it took.
  if (begunEmpty) for (const n of pl.names) if (n.gain_cents !== null && !pl.cost_not_known.includes(n.symbol)) same(['26'], n.gain_cents === (held.find(h => h.symbol === n.symbol)?.value_cents ?? 0) + await moved(n.symbol));
  same(['26', '43'], p !== null && sum(earned.names.map(n => n.gain_cents)) === p.gain_cents && sum(earned.sectors.map(s => s.gain_cents)) === p.gain_cents);
  same(['27'], history.days.find(d => d.date === last.date)?.value_cents === last.value && history.day?.value_cents === last.value && history.day.cash_cents === last.cash && sum(history.day.holdings.map(h => h.value_cents)) + last.cash === last.value
    && closes.every(c => history.days.find(d => d.date === c.date)?.value_cents === c.value));

  // Of the newest stored moment.
  const newest = (await db.prepare(NEWEST).bind(account).first<{ id: string; value: number; cash: number; positions: string }>())!, shares = JSON.parse(newest.positions) as { symbol: string; value_cents: number }[];
  const [front, side, folio, split, card] = [await ask<Today>('/today'), await ask<Menu>('/menu'), await ask<Portfolio>('/portfolio'), await ask<Allocation>('/allocation'), await ask<Scorecard>('/scorecard?range=all')];
  same(['01'], front.portfolio.value_cents === newest.value); same(['02'], side.value_cents === newest.value);
  same(['03'], folio.value_cents === newest.value && folio.cash_cents === newest.cash && sum(folio.holdings.map(h => h.value_cents)) === newest.value - newest.cash);
  same(['25'], split.total_cents === newest.value && split.cash?.value_cents === newest.cash && sum(split.classes.map(c => c.value_cents)) === newest.value - newest.cash && sum(split.sectors.map(c => c.value_cents)) === newest.value - newest.cash);
  // On a segment's first evening the newest line may still be the one from before it, and the Scorecard then shows none.
  if (card.pentad_bps !== null) same(['01', '03', '20'], card.pentad_bps === front.portfolio.since_start_bps && card.pentad_bps === folio.since_start_bps);
  const oneMoment = newest.id === last.id;
  for (const h of shares) {
    const own = await ask<Position>(`/positions/${encodeURIComponent(h.symbol)}`), row = split.names.find(n => n.symbol === h.symbol);
    same(['03', '04', '25'], own.value_cents === h.value_cents && folio.holdings.find(x => x.symbol === h.symbol)?.value_cents === h.value_cents && row?.value_cents === h.value_cents && row.weight_bps === own.weight_bps);
    if (oneMoment && begunEmpty) same(['04', '26'], own.return_cents === (pl.names.find(n => n.symbol === h.symbol)?.open_cents ?? null));
  }
  return { compared: [...compared].sort(), differs: [...differs].sort(), whole: oneMoment && begunEmpty && shares.length > 0 && pl.names.some(n => n.made_cents !== null && n.made_cents !== 0) };
}

/** Writes how it came out, once a night. A look that could not be made is no agreement. */
export async function checkMoney(env: Env, now: string): Promise<void> {
  const account = await theAccount(env.DB);
  if (account === null) return;
  let note: MoneyNote | null = null, failed = false;
  try { note = await compareMoney(env, account, now); } catch (error) { failed = true; logError('money-agrees', error, {}); }
  if (!note && !failed) return;
  const id = `money-agrees-${london(Date.parse(now)).date}`;
  await recordJob(env.DB, { id, runId: id, step: MONEY_STEP, startedAt: now, finishedAt: now, ok: note !== null && note.differs.length === 0, items: note?.compared.length ?? 0, dropped: 0, costMicroUsd: 0, note: note && JSON.stringify(note) });
}
