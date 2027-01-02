// What a job of the engine is, and what it is given to work with (docs/36-intelligence.md section 1). Each source is a job of its own, so that one that fails
// stops no other (INT-002).
import type { Env } from '../env.ts';
import type { Drop, ProviderClient } from '../providers/client.ts';
import type { Slot } from './slots.ts';

export interface Result { items: number; kept: number; bytes: number; /** The time of the newest thing that came. */ newestAt: string | null; note: string | null }
export interface Work {
  env: Env;
  now: () => number;
  client: (within?: number) => ProviderClient;
  sleep: (ms: number) => Promise<void>;
  /** One step of the Workflow. None begins in the evening run's time or when this turn is over: then the job stops where it is, and the slot is taken up again later. */
  step: <T>(name: string, work: () => Promise<T>) => Promise<T>;
}
export interface Job {
  /** A source's id in config/intel-sources.json, or the name of a job that works on what was read (look.ts). */
  source: string;
  slots: (now: number) => Slot[];
  /** Slots in one turn, so that catching up leaves time for the others. */
  most: number;
  work: (w: Work, slot: string) => Promise<Result>;
}

/** The source gave nothing that can be used. It is written down, and tried again later. `drop`: the call it failed on, when it was one. */
export class Failed extends Error {
  readonly drop: Drop | null;
  constructor(message: string, drop: Drop | null = null) { super(message); this.drop = drop; }
}
/** There is no room for this today. Nothing went wrong, so nothing is written down. */
export class Later extends Error {}

export const said = ({ endpoint, reason, status }: Drop): string => `${endpoint} ${reason}${status ? ` (${status})` : ''}`;
/** The answer, or the job ends here with what was wrong. */
export function answered<T>(got: (T & { ok: true }) | { ok: false; drop: Drop }): T & { ok: true } {
  if (!got.ok) throw new Failed(said(got.drop), got.drop);
  return got;
}
