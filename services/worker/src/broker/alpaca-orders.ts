// Placing and cancelling at Alpaca (docs/45-broker-spec.md section 2). Paper only, as the reading is (alpaca.ts). Only deskFor makes one,
// and it is locked in the code (connect.ts).
import { ONE, formatDecimal } from '@pentad/core/decimal';
import { AlpacaReads, codeOf, connection, exchange, orderOf, read, silent, type AlpacaOptions, type Connection } from './alpaca.ts';
import { BrokerError, assertSendable, orderForm, type Broker, type BrokerOrder, type OrderRequest } from './broker.ts';

export class AlpacaBroker extends AlpacaReads implements Broker {
  readonly #to: Connection;
  #checked: Promise<void> | null = null;
  constructor(options: AlpacaOptions) { super(options); this.#to = connection(options); }

  async placeOrder(order: OrderRequest): Promise<BrokerOrder> {
    assertSendable(order);
    await (this.#checked ??= this.#checkAccount().catch((error: unknown) => { this.#checked = null; throw error; }));
    const form = orderForm(order), text = (v: bigint | null): string | undefined => (v === null ? undefined : formatDecimal(v));
    const { status, body } = await exchange(this.#to, 'POST', '/v2/orders', 'orders', {
      symbol: order.symbol, qty: formatDecimal(order.qty), side: form.side, type: form.type, time_in_force: form.timeInForce, limit_price: text(form.limitPrice), stop_price: text(form.stopPrice),
      client_order_id: order.clientOrderId, extended_hours: false,
      // Says that a sale only ever closes what is held, so that Alpaca itself refuses one that would go short.
      ...(order.assetClass === 'us_equity' ? { position_intent: form.side === 'buy' ? 'buy_to_open' : 'sell_to_close' } : {}),
    });
    const made = status === 200 || status === 201 ? read(() => orderOf(body)) : null;
    // A refusal may be about an id that is already used: then the first order is there, and it is the answer.
    const found = made ?? await this.getOrder(order.clientOrderId);
    if (!found) throw new BrokerError('refused', refusal(status, body));
    const same = found.clientOrderId === order.clientOrderId && found.symbol === order.symbol && found.qty === order.qty && found.side === form.side && found.type === form.type
      && found.timeInForce === form.timeInForce && found.limitPrice === form.limitPrice && found.stopPrice === form.stopPrice;
    if (!same) throw silent('the broker holds a different order under this id');
    return found;
  }

  async cancelOrder(brokerOrderId: string): Promise<void> {
    const { status, body } = await exchange(this.#to, 'DELETE', `/v2/orders/${encodeURIComponent(brokerOrderId)}`, 'order');
    if (status !== 204 && status !== 200) throw new BrokerError('refused', refusal(status, body));
  }

  /** Before the first order: paper, not blocked, and set so that it can neither sell short nor borrow (BRK-003, SEC-004). */
  async #checkAccount(): Promise<void> {
    const a = await this.account();
    if (!a.canTrade || !a.noShorting || a.marginMultiplier !== ONE) throw new BrokerError('refused', 'the account is blocked, or may sell short or borrow');
  }
}

/** The status and Alpaca's own number for it. */
const refusal = (status: number, body: unknown): string => { const code = codeOf(body); return `Alpaca refused (${status}${code === undefined ? '' : `, ${code}`})`; };
