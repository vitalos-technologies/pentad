// The practice evenings before a broker is connected (ADR-020; docs/50-phases.md, Phase 4): ten of them have to publish, on real data, before the Owner
// says go. They work with a pretend account: a fixed sum in cash and nothing held.
//
// Nothing pretend can outlive the day on which the real one is connected. The proposals carry the mode "dry": an order must have
// its proposal's mode and can only be "paper" or "live", which the database holds (migrations 0001 and 0007), so none can ever
// become an order. Their calls are never opened, so none is graded. No snapshot, line or loss day is written, so no pretend sum is
// taken for the account's value later. The screens show proposals of the mode in use, so these are on none of them. And once
// the account ever had a broker there is no such evening any more, whatever the settings say.
import trading from '../../../../config/trading.json';
import { londonDate } from '@pentad/core/days';
import { ONE, parseDecimal } from '@pentad/core/decimal';
import { managerStep, storedAnswer } from '../agents/manager.ts';
import type { ResearchDeps } from '../agents/research.ts';
import type { Broker, BrokerAccount, BrokerAsset } from '../broker/broker.ts';
import { areBuysStopped, isSwitchOn, type Filings, type GateState, type Splits } from '../broker/state.ts';
import { whyNoBuys, type Env } from '../env.ts';
import { candidatesStep } from '../pipeline/candidates.ts';
import { practiceReportStep } from '../pipeline/phase4-report.ts';
import { publishStep } from '../pipeline/publish.ts';
import { ProviderClient } from '../providers/client.ts';
import { ListedSplits } from '../providers/splits.ts';
import { FilingLook } from './filing-look.ts';
import { tradingTerms } from '../storage/members.ts';
import type { ThinkingStep } from './daily.ts';
import { hadBroker, runIdOf } from './end.ts';

type Settings = Pick<Env, 'APP_ENV' | 'BROKER' | 'DATA_SOURCE' | 'TRADING_MODE'>;
/** Real data can only be read in production, because only its Worker holds the keys (env.ts). Never beside a real broker. */
export const isDryRun = (env: Settings): boolean => env.APP_ENV === 'production' && env.BROKER === 'fake' && env.DATA_SOURCE === 'live' && env.TRADING_MODE === 'paper';

const CASH = BigInt(trading.trial.STARTING_CASH_USD) * 100n;
const ACCOUNT: BrokerAccount = { mode: 'paper', canTrade: true, noShorting: true, marginMultiplier: ONE, cashCents: CASH, equityCents: CASH };

/** What a broker says of a name, as the list of names has it: its rows come from Alpaca's own. Null for one that is not on it. */
async function assetOf(db: D1Database, symbol: string): Promise<BrokerAsset | null> {
  const row = await tradingTerms(db, symbol, londonDate(new Date().toISOString()));
  if (!row) return null;
  const coin = row.assetClass === 'crypto';
  return { symbol, assetClass: row.assetClass, tradable: true, fractionable: row.fractionable === 1, qtyStep: coin ? parseDecimal(row.qtyStep) : null, priceStep: coin && row.priceStep !== null ? parseDecimal(row.priceStep) : null, minQty: null };
}

/** Only what the evening reads. There is no way to place an order in it, and none to add one by mistake: the type has none. */
const readsOf = (db: D1Database): Pick<Broker, 'account' | 'positions' | 'openOrders' | 'asset'> =>
  ({ account: () => Promise.resolve(ACCOUNT), positions: () => Promise.resolve([]), openOrders: () => Promise.resolve([]), asset: symbol => assetOf(db, symbol) });

/** The account is worth what it was at the last close, because nothing is held. The switch and a loss day are the real ones. */
const stateOf = async (db: D1Database, accountId: string): Promise<GateState> => ({
  mode: 'paper', isSafe: true, canTrade: true, clock: null, cashCents: CASH, reservedCents: 0n, positions: [], openOrders: [], busySymbols: new Set(), stopSymbols: new Set(), portfolioValueCents: CASH, previousCloseValueCents: CASH, netFlowsCents: 0n,
  approvedBuyIdsToday: [], withoutStop: [], unanswered: 0, strangers: [], killSwitchOn: await isSwitchOn(db, accountId), buysStopped: await areBuysStopped(db, accountId),
});

/** Splits are asked of Alpaca's price service and the filings of the SEC, as on any evening. A list that does not come in this time is not known now. */
const SPLITS_MS = 20_000;

/** The deciding steps without the ones that would write down what the account is worth. */
export function dryRunSteps(env: Env, deps: () => ResearchDeps, splits: Splits = new ListedSplits(() => new ProviderClient(env, { patienceMs: SPLITS_MS })), filings: Filings = new FilingLook(env, () => new ProviderClient(env, { patienceMs: SPLITS_MS }))): ThinkingStep[] {
  if (!isDryRun(env)) return [];
  const broker = readsOf(env.DB);
  const steps: ThinkingStep[] = [
    { name: 'candidates', decides: true, work: run => candidatesStep(env, run, broker) },
    { name: 'manager', decides: true, work: run => managerStep(env, run, broker, deps) },
    {
      name: 'publish', decides: true, work: async run => publishStep({ db: env.DB, broker, splits, filings, tradingMode: 'paper', now: () => new Date().toISOString() }, run,
        { answer: await storedAnswer(env, run) ?? null, whyNoBuys: () => whyNoBuys(env), storedAs: 'dry' }, () => stateOf(env.DB, run.accountId)),
    },
    { name: 'report', work: run => practiceReportStep(env, run) },
  ];
  return steps.map(s => ({
    ...s, work: async (run, held, attempt) => (await hadBroker(env.DB, run.accountId, runIdOf(run.accountId, ''))
      ? { items: 0, dropped: 0, costMicroUsd: 0, note: 'not done: a real account was connected before, and none is pretended beside it', whole: false }
      : s.work(run, held, attempt)),
  }));
}
