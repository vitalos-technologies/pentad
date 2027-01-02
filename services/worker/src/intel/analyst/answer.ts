// What the analyst may answer (docs/36-intelligence.md section 5, ADR-044): ids from its sheet and words from a closed list. It writes no sentence, so none
// of its own can be wrong: code wrote each of them before it was asked.
import { z } from 'zod';

/** The parts of a report. */
export const LISTS = ['summary', 'changed', 'matters', 'bull', 'bear', 'risks', 'ahead', 'reaction', 'against', 'portfolio', 'watch', 'gaps'] as const;
export type ListName = (typeof LISTS)[number];
export const KINDS = ['fact', 'worked_out', 'reading', 'unconfirmed', 'gap'] as const;
export type Kind = (typeof KINDS)[number];

/** The parts it chooses for. The others are code's alone. */
export const CHOSEN = ['summary', 'changed', 'bull', 'bear', 'ahead', 'watch'] as const;
/** What an event may touch. Code says which of them go with an item. */
export const TOUCHES = ['sales', 'margins', 'costs', 'demand', 'cash', 'trust'] as const;
export type Touch = (typeof TOUCHES)[number];

const Ids = z.array(z.string());
export const Choice = z.strictObject({ ...Object.fromEntries(CHOSEN.map(l => [l, Ids])) as Record<(typeof CHOSEN)[number], typeof Ids>, matters: z.array(z.strictObject({ item: z.string(), touches: z.enum(TOUCHES) })) });
export type Choice = z.infer<typeof Choice>;
