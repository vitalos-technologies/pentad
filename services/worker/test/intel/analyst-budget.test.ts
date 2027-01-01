import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import config from '../../../../config/intelligence.json' with { type: 'json' };
import prices from '../../../../config/ai-prices.json' with { type: 'json' };
import trading from '../../../../config/trading.json' with { type: 'json' };
import { d1Ledger } from '../../src/agents/ledger.ts';
import { Meter } from '../../src/agents/meter.ts';
import { agentSetups } from '../../src/agents/setups.ts';
import { engineLedger, engineMeter } from '../../src/intel/analyst/budget.ts';
import { analystSetups } from '../../src/intel/analyst/setup.ts';

const db = env.DB, M = 1_000_000, OWN = config.ai.INTEL_AI_DAILY_USD * M, KEEP = config.ai.KEEP_FOR_EVENING_USD * M, ALL = trading.budgets.AI_DAILY_BUDGET_USD * M;
const models = { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, evening = agentSetups(models), analyst = analystSetups(models);
let n = 0;
const others = (day: string, micro: number): Promise<unknown> => d1Ledger(db, day).setAside(`other${++n}`, 'm', micro, 100 * M);
/** Takes as much as it gets, a piece at a time. */
const fill = async (day: string, piece = 50_000): Promise<number> => { const l = engineLedger(db, day); while (await l.setAside(`intel:${day}:${++n}`, 'm', piece, OWN) === 'added'); return l.spentMicro(); };

describe('the engine and the evening share a day (INT-042)', () => {
  it('stops at its own limit, and what a call really cost counts in place of what was set aside', async () => {
    const l = engineLedger(db, '2051-01-01');
    expect(await fill('2051-01-01')).toBe(OWN);
    expect(await l.setAside('intel:one-more', 'm', 1, OWN)).toBe('over');
    await l.settle(`intel:2051-01-01:${n - 1}`, 10_000);
    expect(await l.setAside('intel:one-more', 'm', 40_000, OWN)).toBe('added');
    expect(await l.setAside('intel:one-more', 'm', 1, OWN)).toBe('taken');
    expect(await l.spentMicro()).toBe(OWN);
    await expect(l.setAside('daily-2051:manager', 'm', 1, OWN)).rejects.toThrow('an id of its own');
  });
  it('never takes the last of it twice', async () => {
    const l = engineLedger(db, '2051-01-02'), got = await Promise.all(Array.from({ length: 40 }, (_, k) => l.setAside(`intel:p${k}`, 'm', 300_000, OWN)));
    expect(got.filter(g => g === 'added')).toHaveLength(Math.floor(OWN / 300_000));
  });
  it.each([[0, OWN], [KEEP, OWN], [ALL - OWN + 500_000, OWN - 500_000], [ALL, 0]])('when the others have spent %d it gets %d', async (spent, gets) => {
    const day = `2051-02-${String(++n % 28 + 1).padStart(2, '0')}x${spent}`;
    if (spent) await others(day, spent);
    expect(await fill(day)).toBe(gets);
  });

  it('leaves the evening everything that is kept for it, whoever comes first', async () => {
    // What research may spend stops short of the limit by what the manager needs.
    expect(OWN + KEEP + evening.fundamentals.keepMicro).toBeLessThanOrEqual(ALL);
    for (const [k, first] of [0, 1_500_000, KEEP].entries()) {
      const day = `2051-03-0${k + 1}`, l = d1Ledger(db, day);
      if (first) await others(day, first);
      await fill(day);
      for (let done = first; done < KEEP; done += 100_000) expect(await l.setAside(`evening${++n}`, 'm', 100_000, ALL - evening.fundamentals.keepMicro)).toBe('added');
      await fill(day);
      expect(await l.setAside(`manager${++n}`, 'm', evening.fundamentals.keepMicro, ALL)).toBe('added');
    }
  });
  it('a hard evening after the engine has used all of its day: no call is refused', async () => {
    const day = '2051-04-01', meter = new Meter(trading.budgets.AI_DAILY_BUDGET_USD, d1Ledger(db, day), prices);
    await fill(day);
    // 17 steps of 39 calls, each with a long sheet and none ever settled, and the manager asked four times over.
    const got: unknown[] = [];
    for (let k = 0; k < 17 * 39; k++) got.push(await meter.reserve(`hard${++n}`, evening.sentiment.model, 34_000, evening.sentiment.maxTokens, evening.sentiment.keepMicro));
    for (let k = 0; k < 4; k++) got.push(await meter.reserve(`hard${++n}`, evening.manager.model, 45_000, evening.manager.maxTokens, evening.manager.keepMicro));
    expect(got.filter(g => g === 'over' || g === 'taken')).toEqual([]);
  });
  it('names leave the brief and the second manager enough of the engine\'s own day', async () => {
    const day = '2051-05-01', meter = engineMeter(db, day), { name, market } = analyst;
    for (let k = 0; ; k++) if (await meter.reserve(`intel:n${++n}`, name.model, 30_000, name.maxTokens, name.keepMicro) === 'over') { expect(k).toBeGreaterThan(200); break; }
    const last = await Promise.all([1, 2].flatMap(() => [meter.reserve(`intel:b${++n}`, market.model, 50_000, market.maxTokens, market.keepMicro), meter.reserve(`intel:m${++n}`, evening.manager.model, 50_000, evening.manager.maxTokens, 0)]));
    expect(last).not.toContain('over');
  });
});
