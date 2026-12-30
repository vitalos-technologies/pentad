// Recorded prices for the broker's tests: one share, one coin, two US sessions (Tuesday and Wednesday, winter time).
import { parseDecimal as d } from '@pentad/core/decimal';
import { FakeBroker, type FakeMarket } from '../../src/broker/fake.ts';

export { d };
export const market = (over: Partial<FakeMarket> = {}): FakeMarket => ({
  cashCents: 10_000_000n,
  sessions: [
    { open: '2026-12-29T14:30:00Z', close: '2026-12-29T21:00:00Z' },
    { open: '2026-12-30T14:30:00Z', close: '2026-12-30T21:00:00Z' },
    { open: '2026-12-31T14:30:00Z', close: '2026-12-31T21:00:00Z' },
    { open: '2027-01-04T14:30:00Z', close: '2027-01-04T21:00:00Z' },
  ],
  assets: [
    { symbol: 'NOVA', assetClass: 'us_equity', tradable: true, fractionable: true, qtyStep: null, priceStep: null, minQty: null },
    { symbol: 'WHOL', assetClass: 'us_equity', tradable: true, fractionable: false, qtyStep: null, priceStep: null, minQty: null },
    { symbol: 'GONE', assetClass: 'us_equity', tradable: false, fractionable: true, qtyStep: null, priceStep: null, minQty: null },
    { symbol: 'COIN/USD', assetClass: 'crypto', tradable: true, fractionable: true, qtyStep: d('0.0001'), priceStep: d('0.01'), minQty: d('0.0001') },
  ],
  prices: {
    NOVA: [
      { at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-29T16:00:00Z', price: d('420') },
      { at: '2026-12-30T14:30:00Z', price: d('413') }, { at: '2026-12-30T16:00:00Z', price: d('379') }, { at: '2026-12-30T17:00:00Z', price: d('400') },
    ],
    WHOL: [{ at: '2026-12-29T14:30:00Z', price: d('10') }],
    'COIN/USD': [
      { at: '2026-12-29T00:00:00Z', price: d('200') }, { at: '2026-12-29T23:00:00Z', price: d('183.5') }, { at: '2026-12-30T02:00:00Z', price: d('150') },
    ],
  },
  ...over,
});

/** A fake broker and the hands of its clock. */
export const at = (start: string, over: Partial<FakeMarket> = {}): { broker: FakeBroker; clock: { now: string } } => {
  const clock = { now: start };
  return { broker: new FakeBroker(market(over), () => clock.now), clock };
};
