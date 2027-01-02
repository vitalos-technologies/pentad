// Research centre, Agent report and Decision journal: screens 32, 33 and 34 (APP-232 to APP-234, ADR-026).
import { z } from 'zod';
import { Call, Check, Signal, bps, credit, decimal, envelope, expired_because, named, runStatus, time } from './common.ts';
import { Verdict } from './markets.ts';
import { Order, Proposal } from './trading.ts';

export const ResearchCheck = z.enum(['fundamentals', 'sentiment', 'technicals']);
export type ResearchCheck = z.infer<typeof ResearchCheck>;
const evening = z.strictObject({
  id: z.string(), date: z.iso.date(), status: runStatus, finished_at: time.nullable(),
  /** It worked with a pretend account (ADR-020): no order can come of it. */
  practice: z.boolean(),
});

/** `sign` is "none" when there is no verdict, or there was nothing to judge the name on. */
const mark = z.strictObject({ sign: Signal, label: z.string() });
export const ResearchName = z.strictObject({
  ...named, pinned: z.boolean(), held: z.boolean(),
  checks: z.strictObject({ fundamentals: mark, sentiment: mark, technicals: mark }),
  call: Call.nullable(),
  /**
   * The checks whose sign is another than on the last evening on which they had something to judge, at most 14 days back. `on` is that day when it isn't the
   * evening before. One that has nothing to judge now is not among them: it is missing. Null when there is no such evening for any check of the name.
   */
  changed: z.array(z.strictObject({ check: ResearchCheck, from: Signal.exclude(['none']), on: z.iso.date().nullable() })).nullable(),
  /** The checks without a verdict of this evening, and why: in words written by code. One carried over from an earlier day is among them. */
  missing: z.array(z.strictObject({ check: ResearchCheck, why: z.string() })),
});
export type ResearchName = z.infer<typeof ResearchName>;
export const ResearchCentre = z.strictObject({
  ...envelope, credit,
  /** Null before an evening has finished. */
  run: evening.nullable(),
  /** `due` is the whole list of that evening, `done` those with all three checks made that evening, `pinned` the Owner's own names. */
  due: z.int().min(0), done: z.int().min(0), pinned: z.int().min(0),
  /** The US market was closed, so shares kept their earlier verdicts. */
  coins_only: z.boolean(),
  /** The finished evening before, if it is at most 14 days back, and whether it was a whole one. */
  compared_with: z.strictObject({ date: z.iso.date(), whole: z.boolean() }).nullable(),
  /** Pinned first in their order, then what is held, then by name. */
  names: z.array(ResearchName),
});
export type ResearchCentre = z.infer<typeof ResearchCentre>;

const fact = z.strictObject({
  id: z.string(), label: z.string(), value: z.string(), period: z.string().nullable(), source: z.string(), date: z.iso.date().nullable(),
  /** The verdict rests on it. */
  used: z.boolean(),
});
/** `headline` and `source` are a stranger's words: shown as plain text, never as markup or a link. */
const story = z.strictObject({ id: z.string(), headline: z.string(), source: z.string(), published_at: time, /** How the AI read it. Null when that was not kept. */ read_as: z.enum(['bullish', 'bearish', 'neutral']).nullable(), used: z.boolean() });
const read = z.strictObject({
  verdict: Verdict,
  /** The day the verdict is of, when it was carried over from an earlier evening. What the agent had is of that day too. */
  from: z.iso.date().nullable(),
  /** What the agent had in front of it, as it was stored then. Null when it was not kept, or there was none. */
  had: z.strictObject({ facts: z.array(fact), stories: z.array(story), /** Figures that were not there. */ missing: z.array(z.string()) }).nullable(),
});
export const AgentReport = z.strictObject({
  ...envelope, credit, ...named, name: z.string(), run: evening,
  fundamentals: read, sentiment: read,
  technicals: z.strictObject({ verdict: Verdict, above_bps: bps.nullable(), rising_weeks: z.int().nullable(), average: decimal.nullable() }),
  /** The manager's call with its reason, or null when it made none. */
  manager: z.strictObject({ call: Call, weight_bps: bps.nullable(), reason: z.string().nullable(), note: z.string().nullable() }).nullable(),
  /** Which checks point which way. They disagree when both `plus` and `minus` have one. */
  signs: z.strictObject({ plus: z.array(ResearchCheck), equal: z.array(ResearchCheck), minus: z.array(ResearchCheck), none: z.array(ResearchCheck) }),
});
export type AgentReport = z.infer<typeof AgentReport>;

export const Decision = z.strictObject({
  id: z.string(), ...named, run_id: z.string(), /** Whether that evening has a report on the name that can be opened. */ has_report: z.boolean(), at: time, practice: z.boolean(),
  call: Call, weight_bps: bps.nullable(), /** Null for one from before code wrote the reasons (ADR-021). */ reason: z.string().nullable(), note: z.string().nullable(),
  /** Null when no order was proposed, and always for a practice evening. */
  proposal: z.strictObject({
    id: z.string(), side: z.enum(['buy', 'sell']), status: Proposal.shape.status, expired_because,
    /** The risk checks it failed, at its latest pass. */
    failed: z.array(Check),
    /** The Owner's own answer and when. Null when there was none. */
    answer: z.strictObject({ what: z.enum(['approved', 'confirmed', 'skipped']), at: time }).nullable(),
  }).nullable(),
  /** The order that came of it. Null without one, and always for a blocked idea. */
  order: z.strictObject({ id: z.string(), status: Order.shape.status, qty: decimal, filled_qty: decimal, avg_fill_price: decimal.nullable() }).nullable(),
  /** `of` says what was graded: a trade that was filled, or the call alone. `let_go`: its prices never came, so it counts as wrong. Null before the first grade, and for a call that is not graded. */
  grade: z.strictObject({ of: z.enum(['trade', 'call']), grade: z.enum(['right', 'wrong']), final: z.boolean(), move_bps: bps.nullable(), let_go: z.boolean() }).nullable(),
});
export type Decision = z.infer<typeof Decision>;
export const DecisionJournal = z.strictObject({
  ...envelope, credit,
  /** Newest first. A Hold is among them: it is a decision not to trade. */
  items: z.array(Decision),
  /** For the next page, or null at the end. */
  next: z.string().nullable(),
});
export type DecisionJournal = z.infer<typeof DecisionJournal>;
