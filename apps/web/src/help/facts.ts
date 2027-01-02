// Every figure the help says. The settings are read from the files that the engine itself reads, so a changed limit changes its article
// too. What the engine holds in its own code stands under FIXED, and apps/web/test/help.test.tsx compares each with that code.
import { approval, budgets, filings, grading, news, risk, run, signals, sizing, trial, universe, watchlist } from '../../../../config/trading.json';
import { switched_off } from '../../../../config/providers.json';
import { discipline_window_weeks, max_drawdown_pct, max_drawdown_worse_than_benchmark_pts, min_final_grades, min_hit_rate_pct, min_runs_complete_pct } from '../../../../config/go-live.json';
import { money } from '@pentad/core/format';

const dollars = (n: number): string => money(BigInt(Math.round(n * 100))).replace(/\.00$/, '');

export const FIXED = {
  signInHours: 24, approvalMinutes: 10, undoSeconds: 5, noStopMinutes: 10, compareMinutes: 15, alertMinutes: 5, alertsMost: 50, devicesMost: 10, offlineHours: 24, resetHours: 24, passkeyNoticeDays: 7, newsDays: 3, buildsADay: 3, listDays: 3,
  safetyRepeatMinutes: 30, checksShown: 10, poolShares: 286, poolCoins: 34, gradeWaitDays: 30, carryDays: 7, bigMove: '25%', coinStopRoom: '1%', remindMinutes: 30, remindAt: '08:00', alwaysMinutes: 60, compareCoinMinutes: 60,
} as const;

export const F = {
  us: universe.UNIVERSE_US, global: universe.UNIVERSE_GLOBAL, coins: universe.UNIVERSE_CRYPTO, names: universe.UNIVERSE_US + universe.UNIVERSE_GLOBAL + universe.UNIVERSE_CRYPTO, listChange: `${universe.REBUILD_MAX_CHANGE_PCT}%`,
  slots: watchlist.WATCHLIST_SLOTS, followed: 50, runTime: run.RUN_TIME_LONDON, shortlist: run.MANAGER_SHORTLIST,
  sources: news.TRUSTED_SOURCES.filter(s => s !== 'AP'),
  window: signals.TECHNICALS_WINDOW, weeks: signals.TECHNICALS_RISING_WEEKS, fPlus: signals.FUNDAMENTALS_PLUS_MIN, fMinus: signals.FUNDAMENTALS_MINUS_MAX, sPlus: `${signals.SENTIMENT_PLUS_MIN_PCT}%`, sMinus: `${signals.SENTIMENT_MINUS_MAX_PCT}%`, stories: signals.SENTIMENT_MIN_LABELLED,
  pluses: signals.BUY_MIN_PLUSES, chaseShares: `${signals.CHASE_GUARD_PCT.us_equity}%`, chaseCoins: `${signals.CHASE_GUARD_PCT.crypto}%`, chaseDays: signals.CHASE_GUARD_SESSIONS,
  size: `${sizing.DEFAULT_POSITION_PCT}%`, sizeMin: `${sizing.MIN_POSITION_PCT}%`, sizeMax: `${sizing.MAX_PROPOSED_POSITION_PCT}%`, bufferShares: `${sizing.LIMIT_BUFFER_BPS / 100}%`, bufferCoins: `${sizing.COIN_LIMIT_BUFFER_BPS / 100}%`,
  maxPosition: `${risk.MAX_POSITION_PCT}%`, stop: `${risk.STOP_LOSS_PCT}%`, tradesADay: risk.MAX_NEW_TRADES_PER_DAY, dayLoss: `${risk.DAILY_LOSS_LIMIT_PCT}%`,
  bankrupt: filings.NO_BUY_DAYS_AFTER_8K['1.03'], accounts: filings.NO_BUY_DAYS_AFTER_8K['4.02'], delisting: filings.NO_BUY_DAYS_AFTER_8K['3.01'], filingsDays: filings.FILINGS_READ_WITHIN_DAYS,
  newsBankrupt: news.NO_BUY_DAYS_AFTER_NEWS.bankruptcy, newsFraud: news.NO_BUY_DAYS_AFTER_NEWS.fraud, newsHalt: news.NO_BUY_DAYS_AFTER_NEWS.halt,
  aiDay: dollars(budgets.AI_DAILY_BUDGET_USD),
  bandShares: `${grading.GRADE_BAND_PCT.us_equity}%`, bandCoins: `${grading.GRADE_BAND_PCT.crypto}%`, horizon: grading.GRADE_HORIZON_DAYS, costShares: `${grading.COST_MODEL_BPS.us_equity / 100}%`, costCoins: `${grading.COST_MODEL_BPS.crypto / 100}%`,
  cash: dollars(trial.STARTING_CASH_USD), weeksMin: trial.MIN_WEEKS, weeksMax: trial.MAX_WEEKS,
  goGrades: min_final_grades, goHits: `${min_hit_rate_pct}%`, goFall: `${-max_drawdown_pct}%`, goWorse: max_drawdown_worse_than_benchmark_pts, goRuns: `${min_runs_complete_pct}%`, goWindow: discipline_window_weeks,
  ...FIXED,
};

/** What is on or off today, so that no article says more than the app does (APP-014). */
export const ON = {
  news: !news.WITHOUT_NEWS,
  /** Without a coin's own figures its Fundamentals has no verdict, and a buy needs one from every check in use. */
  coinFigures: !(switched_off).includes('coingecko'),
  earnings: !(switched_off).includes('finnhub'),
  manual: approval.APPROVAL_MODE === 'manual',
};
