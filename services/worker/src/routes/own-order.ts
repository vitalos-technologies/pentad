// The Owner starts an order (screen 64, ADR-031, ADR-036): what it is made from, and the change that makes the proposal and sends nothing.
// The settings and the idempotency key were checked before this runs. Apart from assets.ts, which the run's own code reads too.
import { Hono, type Context } from 'hono';
import { formatDecimal } from '@pentad/core/decimal';
import { tradingRules } from '@pentad/core/rules';
import { costCents } from '@pentad/core/sizing';
import { demoTicket } from '@pentad/shared/demo';
import { OwnOrderBody, type OwnOrderResult, type Ticket } from '@pentad/shared/schemas';
import config from '../../../../config/trading.json';
import { OWN_ORDERS, ownState, sellOwn, type WhyNot } from '../broker/own.ts';
import type { Desk } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';
import { anyName, nameRow, type NameRow } from '../storage/names.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { newestIfCovered, notCovered } from './assets.ts';
import { SIGN_IN_MS, checks } from './proposal-changes.ts';
import { quoteOf } from './quotes.ts';
import { accountOf, lastCloses, named } from './rows.ts';

const RULES = tradingRules(config);

/** Screen 64: what an order by the Owner's own hand is made from, and why none can be made now. The broker is asked only where such orders are open (own.ts). */
export const ticket = (deskFor: (env: Env) => Desk | null, open = OWN_ORDERS) => async (c: Context<{ Bindings: Env }, '/api/assets/:symbol/ticket'>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, symbol = c.req.param('symbol');
  if (DATA_SOURCE === 'demo') { const found = demoTicket(mode, symbol); return found ? c.json(found) : notCovered(c); }
  const desk = open && mode === 'paper' ? deskFor(c.env) : null, now = desk?.now() ?? new Date().toISOString(), reads = db.batch([nameRow(db, symbol), anyName(db)]);
  const [[row, any], closes, newest, splits, account] = await Promise.all([reads, lastCloses(db, [symbol], now), newestIfCovered(c, reads, symbol), splitsAsOf(db, [symbol], now), accountOf(db)]);
  const name = row?.results[0] as NameRow | undefined;
  if (!name) return any?.results.length ? notCovered(c) : noDataYet(c);
  const own = desk && account !== null ? await ownState(desk, account, symbol) : null, { state, position, asset } = own ?? {}, price = own?.from?.quote.price ?? position?.price ?? null;
  const cash = !state || state.cashCents === null || state.reservedCents === null ? null : state.cashCents - state.reservedCents, worth = state?.portfolioValueCents ?? null, coin = symbol.includes('/');
  return c.json({
    as_of: now, mode, sample: false, ...newest.asked, ...named(symbol, name.name), name: name.name, ...quoteOf(symbol, closes.get(symbol), newest.prices.get(symbol), splits),
    unit: coin ? 'units' : 'shares', qty_step: formatDecimal((coin ? asset?.qtyStep : null) ?? RULES.sizing.shareQtyStep), limit_price: null, stop_price: null,
    value_cents: worth === null ? null : Number(worth), cash_cents: cash === null || cash < 0n ? null : Number(cash),
    held_qty: position && position.qty > 0n ? formatDecimal(position.qty) : null, held_cents: position && position.qty > 0n && price !== null ? Number(costCents(position.qty, price)) : null,
    max_position_bps: Number(RULES.limits.maxPositionBps), why_not: own ? own.why : { code: open && mode === 'paper' ? 'not_connected' : 'practice', proposal_id: null },
  } satisfies Ticket);
};

const WHY: Record<NonNullable<WhyNot>['code'] | 'not_held' | 'busy', string> = {
  practice: 'Buying and selling by hand is not in use.', not_connected: 'The account is not connected.', not_read: 'Alpaca did not answer, so what is held is not known.', stopped: 'Trading is stopped.', buys_stopped: 'Buying is stopped for today.',
  own_waiting: 'Another order of your own waits for your passkey.', own_open: 'Another buy of your own is still open.', not_on_list: 'It is not on the list of stocks and coins.', no_price: 'There is no fresh price.', ticker_unclear: 'It is not clear which share this is at Alpaca now.',
  tries_used: 'That was the 20th try today. Tomorrow it goes on.', evening_run: 'The evening run is going on.', not_held: 'You hold none of it.', busy: 'Something else changed at the same moment, so this was not done. Try again.',
};

/** In the demo, with the sample's figures, the request goes on to the next route. */
export function ownOrders(deskFor: (env: Env) => Desk | null, open = OWN_ORDERS): Hono<App> {
  const routes = new Hono<App>();
  routes.post('/:symbol/order', async (c, next): Promise<Response | undefined> => {
    if (c.env.DATA_SOURCE === 'demo') { await next(); return undefined; }
    const issued = c.get('tokenIssuedAt') as Date | undefined, refused = (code: keyof typeof WHY): Response => fail(c, 409, code, `${WHY[code]} Nothing was sent.`);
    if (!(issued && Date.now() - issued.getTime() <= SIGN_IN_MS)) return fail(c, 401, 'sign_in_again', 'Your sign-in is more than a day old. Sign in again. Nothing was sent.');
    const body = OwnOrderBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'bad_request', 'This order came without what it needs, or with more. Nothing was sent.');
    // The sale comes first. A buy by hand has a change of its own.
    if (!open || c.env.TRADING_MODE !== 'paper' || body.data.side === 'buy') return refused('practice');
    const desk = deskFor(c.env), account = await accountOf(c.env.DB);
    if (!desk || account === null) return refused('not_connected');
    if (desk.tradingMode !== 'paper') return refused('practice');
    const made = await sellOwn(desk, account, c.req.param('symbol'));
    if ('refused' in made) return refused(typeof made.refused === 'string' ? made.refused : made.refused.code);
    const ready = made.checked.ok;
    return c.json({
      as_of: desk.now(), mode: desk.tradingMode, sample: false, ...checks(made.checked), outcome: ready ? 'ready' : 'blocked', proposal_id: made.proposalId,
      message: ready ? 'Look at the order, and confirm it with your passkey within ten minutes.' : 'A check failed. Nothing was sent.',
    } satisfies OwnOrderResult);
  });
  return routes;
}
