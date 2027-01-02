// The three limits the Owner can change in the app (ADR-033): how far each goes, what a change of one is, and what the passkey signs.
// Pure. The risk gate and the evenings don't ask it yet: they go by config/trading.json until that part is built.
import { money, plainPct } from './format.ts';

export const LIMIT_NAMES = ['max_position', 'daily_loss', 'ai_budget'] as const;
export type LimitName = (typeof LIMIT_NAMES)[number];
/** The ends are code, and migration 0025 holds the same. In basis points, and in millionths of a dollar for the AI budget. */
export const ENDS: Readonly<Record<LimitName, { label: string; from: number; to: number; step: number }>> = {
  max_position: { label: 'Maximum position', from: 200, to: 2_000, step: 100 },
  daily_loss: { label: 'Daily loss limit', from: 50, to: 500, step: 50 },
  ai_budget: { label: 'AI budget', from: 1_000_000, to: 15_000_000, step: 1_000_000 },
};
/** A raise counts no sooner than this. */
export const RAISE_WAITS_MS = 12 * 3_600_000;

/** A month of the daily AI budget in force can't reach the monthly end of $200 up to here, so above it a change also waits for the stop at that end (ADR-033). */
const AI_WITHOUT_MONTH_STOP = 6_000_000;
/** What a kept value waits for, in the words of the screen and the notice. None of them is in force yet. */
export const keptUntil = (changes: readonly { name: LimitName; to: number }[]): { all: string; ai: string | null } => ({
  all: 'after the ten practice evenings', ai: changes.some(c => c.name === 'ai_budget' && c.to > AI_WITHOUT_MONTH_STOP) ? 'An AI budget above $6 also waits for the stop at $200 a month.' : null,
});

/** Whether this value may be chosen at all. */
export const isOffered = (name: LimitName, value: number): boolean => { const { from, to, step } = ENDS[name]; return Number.isSafeInteger(value) && value >= from && value <= to && value % step === 0; };
/** "10%", "$6". */
export const saidLimit = (name: LimitName, value: number): string => (name === 'ai_budget' ? money(BigInt(value) / 10_000n).replace('.00', '') : plainPct(BigInt(value)));

export type EndOfRaise = 'stopped' | 'loss_limit' | 'lowered' | 'replaced' | 'taken_back';
/** A row of `limit_changes`. */
export interface ChangeRow { name: LimitName; id: string; kind: 'lower' | 'raise' | 'fell_away'; from: number; to: number; countsFrom: string; at: string }
/** A moment at which trading was stopped, or the daily loss limit was reached. */
export interface Met { at: string; why: 'stopped' | 'loss_limit' }
export interface Standing {
  /** The value that counts, without a raise that still waits. */
  value: number;
  waits: { value: number; countsFrom: string; at: string } | null;
  /** The raise that has to be ended in writing before anything else may follow it, and why, when that is known already. */
  open: { id: string; value: number; why: Met['why'] | null } | null;
}
export type Standings = Record<LimitName, Standing | null>;

/**
 * Which value of each limit counts at the moment `at`, and what waits. Pure, and the same whenever it is asked: rows and stops after `at` are left out.
 * `file` holds the values of config/trading.json, where each limit begins. `rows` are one account's in one mode, in the order they were written. A raise
 * that a stop or the loss limit met before it counted never counts, whether or not anybody wrote that down.
 * Null for a limit whose rows can't be read: no value at all then, and never the file's, so that whoever asks refuses.
 */
export function limitsAt(file: Readonly<Record<LimitName, number>>, rows: readonly ChangeRow[], met: readonly Met[], at: string): Standings {
  const now = Date.parse(at), times = met.map(m => ({ at: Date.parse(m.at), why: m.why })).sort((a, b) => a.at - b.at);
  const readable = Number.isFinite(now) && times.every(m => Number.isFinite(m.at)) && rows.every(r => (LIMIT_NAMES as readonly string[]).includes(r.name) && ['lower', 'raise', 'fell_away'].includes(r.kind));
  const of = (name: LimitName): Standing | null => {
    let value = file[name], raise: ChangeRow | null = null, before = -Infinity;
    /** What met the raise before it counted, as far as it was known by then. */
    const metBy = (r: ChangeRow, by: number): Met['why'] | null => times.find(m => m.at >= Date.parse(r.at) && m.at < Date.parse(r.countsFrom) && m.at <= by)?.why ?? null;
    const settle = (by: number): void => { if (raise && Date.parse(raise.countsFrom) <= by && metBy(raise, by) === null) { value = raise.to; raise = null; } };
    for (const r of rows.filter(x => x.name === name)) {
      const made = Date.parse(r.at);
      if (made > now) break;
      if (!(made >= before) || !(Date.parse(r.countsFrom) >= made)) return null;
      before = made;
      settle(made);
      const open = raise;
      if (r.kind === 'fell_away') {
        if (!open || r.from !== open.to || r.to !== value) return null;
        raise = null;
      } else {
        if (open || r.from !== value || !isOffered(name, r.to) || (r.kind === 'raise' ? r.to <= value : r.to >= value)) return null;
        if (r.kind === 'raise') raise = r; else value = r.to;
      }
    }
    settle(now);
    const open = raise, why = open && metBy(open, now);
    return { value, waits: open && !why ? { value: open.to, countsFrom: open.countsFrom, at: open.at } : null, open: open && { id: open.id, value: open.to, why } };
  };
  return readable ? { max_position: of('max_position'), daily_loss: of('daily_loss'), ai_budget: of('ai_budget') } : { max_position: null, daily_loss: null, ai_budget: null };
}

/** What choosing `to` would be, or null when it changes nothing. Taking back a raise that waits needs no passkey. */
export const changeTo = (s: Standing, to: number): 'raise' | 'lower' | 'take_back' | null => (to > s.value ? (s.waits?.value === to ? null : 'raise') : to < s.value ? 'lower' : s.waits ? 'take_back' : null);
/** Why the raise before it ends, in the word that is stored. */
export const endedBy = (open: NonNullable<Standing['open']>, change: 'raise' | 'lower' | 'take_back'): EndOfRaise => open.why ?? ({ raise: 'replaced', lower: 'lowered', take_back: 'taken_back' } as const)[change];

export interface LimitChange { name: LimitName; from: number; to: number }
/** What the Owner's passkey signs for: each raise with both of its values, in the order of the list. Plain text, because the database compares it (migration 0025). */
export const raiseTerms = (raises: readonly LimitChange[]): string => `limits|${LIMIT_NAMES.flatMap(n => raises.filter(r => r.name === n)).map(r => `${r.name}:${r.from}:${r.to}|`).join('')}`;
