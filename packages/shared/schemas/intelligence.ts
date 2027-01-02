// The Intelligence Engine's answers (docs/36-intelligence.md, ADR-037). Screens 68 to 75.
import { z } from 'zod';
import { bps, cents, credit, envelope, named, time } from './common.ts';

export const Direction = z.enum(['improving', 'stable', 'deteriorating', 'mixed']);
export const Freshness = z.enum(['live', 'recent', 'ageing', 'stale', 'unavailable']);
export const RiskLevel = z.enum(['low', 'moderate', 'elevated', 'high', 'critical']);
export const READINGS = ['news', 'momentum', 'insiders', 'events', 'reaction', 'sector', 'macro', 'risk', 'opportunity', 'overall', 'confidence'] as const;
export const ReadingName = z.enum(READINGS);
export type ReadingName = z.infer<typeof ReadingName>;
/** Company events, as docs/36 names them. Words for each stand in packages/shared/intel-words.ts. */
export const EVENTS = ['earnings', 'guidance_up', 'guidance_down', 'profit_warning', 'dividend', 'dividend_cut', 'buyback', 'share_issue', 'deal', 'contract', 'launch', 'appointment', 'departure', 'investigation', 'lawsuit', 'bankruptcy', 'restructuring', 'layoffs', 'supply', 'cyber', 'accounting', 'delisting', 'approval', 'recall', 'upgrade', 'hack', 'unlock', 'other'] as const;
export const EventType = z.enum(EVENTS);
export type EventType = z.infer<typeof EventType>;

/** One reading. `value` null: too little evidence, and `why` says what is missing. It is never shown as zero or as neutral (INT-031). */
export const Reading = z.strictObject({
  reading: ReadingName, value: z.number().nullable(), level: z.string().nullable(), direction: Direction.nullable(), freshness: Freshness, why: z.string().nullable(), at: time.nullable(),
  /** What it was worked out from, in words code wrote: "6 stories, usually 2". */
  parts: z.array(z.strictObject({ label: z.string(), value: z.string() })),
});
export type Reading = z.infer<typeof Reading>;

/** One line of the feed. Code writes `line`; `url` is the story or the filing itself. `inferred`: worked out from a connection, not said by anybody. */
export const FeedItem = z.strictObject({
  id: z.string(), kind: z.enum(['story', 'event', 'insider', 'reading', 'risk', 'opportunity', 'macro', 'report']), symbol: z.string().nullable(), line: z.string(), more: z.string().nullable(),
  tone: z.enum(['good', 'bad', 'neither']), source: z.string(), url: z.url({ protocol: /^https$/ }).nullable(), at: time, inferred: z.boolean(),
});
export type FeedItem = z.infer<typeof FeedItem>;

/** What Claude chose of the sheet and code wrote, statement by statement; `items` are what it rests on (INT-040). */
export const Statement = z.strictObject({ kind: z.enum(['fact', 'worked_out', 'reading', 'unconfirmed', 'gap']), text: z.string(), items: z.array(z.strictObject({ label: z.string(), source: z.string(), url: z.url({ protocol: /^https$/ }).nullable() })) });
export type Statement = z.infer<typeof Statement>;
export const Report = z.strictObject({
  at: time, dropped: z.int().min(0),
  summary: z.array(Statement), changed: z.array(Statement), matters: z.array(Statement), bull: z.array(Statement), bear: z.array(Statement), risks: z.array(Statement), ahead: z.array(Statement),
  reaction: z.array(Statement), against: z.array(Statement), portfolio: z.array(Statement), watch: z.array(Statement), gaps: z.array(Statement),
});
export type Report = z.infer<typeof Report>;

export const Finding = z.strictObject({
  id: z.string(), kind: z.enum(['risk', 'opportunity']), symbol: z.string().nullable(), sub: z.string(), held: z.boolean(), level: RiskLevel.nullable(), strength: z.int().min(0).max(100),
  changed: z.string(), matters: z.string(), triggers: z.array(z.string()), evidence: z.array(FeedItem), against: z.array(z.string()), ahead: z.array(z.string()), risks: z.array(z.string()), ends: z.string(), opened_at: time, changed_at: time,
});
export type Finding = z.infer<typeof Finding>;

export const SectorRow = z.strictObject({ sector: z.string(), value: z.number().nullable(), direction: Direction.nullable(), members: z.int(), covered: z.int(), performance_bps: bps.nullable(), stories_24h: z.int(), leaders: z.array(z.string()), laggards: z.array(z.string()), risks: z.int() });
export type SectorRow = z.infer<typeof SectorRow>;
export const DueDay = z.strictObject({ id: z.string(), title: z.string(), at: time, state: z.enum(['due', 'out']), value: z.string().nullable(), before: z.string().nullable(), source: z.string(), url: z.url({ protocol: /^https$/ }), touches: z.array(z.string()) });
export type DueDay = z.infer<typeof DueDay>;
const engine = { ...envelope, credits: z.array(credit.unwrap()) };

/** 68: the front page. `state` says how the engine itself stands: `sources` counts those it asks itself, `sources_off` how many of them are switched off or were never asked, and `looked_at` is the newest look for risks and opportunities, or null when there was none of late. */
export const Intelligence = z.strictObject({
  ...engine, state: z.strictObject({ sources_ok: z.int(), sources: z.int(), sources_off: z.int(), last_at: time.nullable(), looked_at: time.nullable(), covered: z.int(), names: z.int(), stories_24h: z.int() }),
  market: z.array(Reading), brief: Report.nullable(), moved: z.array(z.strictObject({ ...named, held: z.boolean(), overall: z.number().nullable(), direction: Direction.nullable(), line: z.string() })),
  risks: z.array(Finding), opportunities: z.array(Finding), sectors: z.array(SectorRow), ahead: z.array(DueDay), feed: z.array(FeedItem),
  /** Where the page of the feed after this one begins (`IntelFeed`), or null when there is none. */
  next: z.string().nullable(),
});
export type Intelligence = z.infer<typeof Intelligence>;
/** Where the next page of the feed begins: the time and the id of the last item shown. */
export const FeedCursor = z.string().max(300).regex(/^\d{4}-\d\d-\d\dT[\d:.]+Z~[\w:./-]+$/);
export const IntelFeed = z.strictObject({ ...engine, items: z.array(FeedItem), next: z.string().nullable() });
export type IntelFeed = z.infer<typeof IntelFeed>;

/** 69: one name. */
export const AssetIntelligence = z.strictObject({
  ...engine, ...named, name: z.string(), held: z.boolean(), readings: z.array(Reading), report: Report.nullable(), /** Whether the analyst is at work at all. */ analyst: z.boolean(),
  /** Oldest first; null where there was no reading that day. */
  history: z.array(z.strictObject({ day: z.iso.date(), overall: z.number().nullable(), news: z.number().nullable(), stories: z.int().nullable(), usual: z.number().nullable() })),
  /** Alpaca's articles, for the screen alone: nothing that reads, scores or writes ever sees them (INT-062). Null where a count isn't known. They run up to `until`, and back to `since` where that is less than three days. */
  articles: z.strictObject({ day: z.int().nullable(), three_days: z.int().nullable(), since: time.nullable(), until: time.nullable(), usual: z.number().nullable(), newest_at: time.nullable(), events: z.array(EventType) }),
  insiders: z.array(z.strictObject({ id: z.string(), role: z.string(), person: z.string(), kind: z.enum(['buy', 'sale', 'award', 'option', 'tax', 'gift', 'private', 'other']), planned: z.boolean().nullable(), qty: z.string(), value_cents: cents.nullable(), share_of_held_bps: bps.nullable(), traded_on: z.iso.date(), filed_at: time, url: z.url({ protocol: /^https$/ }) })),
  events: z.array(z.strictObject({ id: z.string(), type: EventType, tone: z.enum(['good', 'bad', 'neither']), weight: z.int().min(1).max(3), standing: z.enum(['confirmed', 'reported']), confidence: z.int(), detail: z.string().nullable(), source: z.string(), url: z.url({ protocol: /^https$/ }), at: time, move_bps: bps.nullable(), sector_move_bps: bps.nullable() })),
  findings: z.array(Finding), connected: z.array(z.strictObject({ symbol: z.string(), how: z.enum(['competitor', 'supplier', 'customer', 'same_sector']), line: z.string().nullable() })), feed: z.array(FeedItem), earlier: z.array(z.strictObject({ id: z.string(), at: time, line: z.string() })),
});
export type AssetIntelligence = z.infer<typeof AssetIntelligence>;

/** 75: one earlier report. `name` null: the day's brief, which is about the whole market. */
export const IntelReport = z.strictObject({ ...engine, id: z.string(), name: z.strictObject({ ...named, name: z.string() }).nullable(), report: Report });
export type IntelReport = z.infer<typeof IntelReport>;

/** 70, 71, 72, 73, 74. */
export const IntelSectors = z.strictObject({ ...engine, sectors: z.array(SectorRow.extend({ names: z.array(z.strictObject({ symbol: z.string(), overall: z.number().nullable(), direction: Direction.nullable() })), feed: z.array(FeedItem) })) });
export type IntelSectors = z.infer<typeof IntelSectors>;
export const IntelCrypto = z.strictObject({ ...engine, mood: z.strictObject({ value: z.int(), label: z.string(), day: z.iso.date(), before: z.int().nullable(), history: z.array(z.strictObject({ day: z.iso.date(), value: z.int() })) }).nullable(), market: z.array(Reading), coins: z.array(z.strictObject({ ...named, overall: z.number().nullable(), direction: Direction.nullable(), line: z.string().nullable(), risk: RiskLevel.nullable() })), feed: z.array(FeedItem) });
export type IntelCrypto = z.infer<typeof IntelCrypto>;
export const IntelFindings = z.strictObject({ ...engine, looked_at: time.nullable(), risks: z.array(Finding), opportunities: z.array(Finding), /** Null when nobody knows what is held. */ exposure: z.array(z.strictObject({ symbol: z.string(), weight_bps: bps.nullable(), lines: z.array(FeedItem) })).nullable() });
export type IntelFindings = z.infer<typeof IntelFindings>;
export const IntelSources = z.strictObject({ ...engine, sources: z.array(z.strictObject({ id: z.string(), name: z.string(), url: z.url({ protocol: /^https$/ }), state: z.enum(['ok', 'late', 'down', 'off', 'evening']), uses: z.string(), stored: z.string(), ai: z.enum(['yes', 'figures', 'no']), kept: z.string(), credit: z.string().nullable(), last_ok_at: time.nullable(), good_share_pct: z.int().nullable(), items_24h: z.int() })), matching: z.strictObject({ precision_pct: z.number(), recall_pct: z.number(), sample: z.int(), marked_on: z.iso.date(), aside_24h: z.int(), names_aside: z.int() }).nullable(), /** What the News page asks for itself, when somebody opens it, and the offices whose records stand on it: how each stood the last time, and when it last answered well. */ headlines: z.array(z.strictObject({ id: z.string(), name: z.string(), state: z.enum(['ok', 'refused', 'unreadable', 'silent', 'not_asked']), at: time.nullable() })), spend: z.strictObject({ today_micro_usd: z.int(), month_micro_usd: z.int(), limit_micro_usd: z.int() }) });
export type IntelSources = z.infer<typeof IntelSources>;
const measures = z.strictObject({ value_cents: cents, return_bps: bps, deepest_fall_bps: bps, swing_bps: bps.nullable(), trades: z.int(), winners_pct: z.int().nullable() });
export const IntelScorecard = z.strictObject({ ...engine, /** Whether the two portfolios are at work, and whether what they do is recorded and not told yet. */ runs: z.boolean(), kept_back: z.boolean(), days: z.int(), began_on: z.iso.date().nullable(), a: measures.nullable(), b: measures.nullable(), line: z.array(z.strictObject({ day: z.iso.date(), a_cents: cents, b_cents: cents, benchmark_cents: cents.nullable() })), differ: z.array(z.strictObject({ symbol: z.string(), day: z.iso.date(), a: z.string(), b: z.string(), why: z.string() })), readings: z.array(z.strictObject({ reading: ReadingName, judged: z.int(), right_pct: z.int().nullable() })) });
export type IntelScorecard = z.infer<typeof IntelScorecard>;
export const ALERTS = ['sentiment', 'news', 'insiders', 'events', 'portfolio_risk', 'sector', 'earnings', 'regulation', 'opportunity', 'disagreement', 'thesis', 'source'] as const;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const IntelAlerts = z.strictObject({ ...envelope, /** Whether any alert is sent at all. */ sending: z.boolean(), kinds: z.array(z.strictObject({ kind: z.enum(ALERTS), on: z.boolean(), level: RiskLevel, names: z.enum(['held', 'pinned', 'all']) })), quiet: z.strictObject({ begins: clock, ends: clock }).nullable() });
export type IntelAlerts = z.infer<typeof IntelAlerts>;
export const IntelAlertChange = z.union([z.strictObject({ kind: z.enum(ALERTS), on: z.boolean(), level: RiskLevel, names: z.enum(['held', 'pinned', 'all']) }), z.strictObject({ quiet: IntelAlerts.shape.quiet })]);
export type IntelAlertChange = z.infer<typeof IntelAlertChange>;
