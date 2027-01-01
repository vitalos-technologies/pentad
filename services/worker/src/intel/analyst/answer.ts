// What the analyst may answer (docs/36-intelligence.md section 5): twelve lists of statements, each with what it is and the items it rests on.
import { z } from 'zod';

export const LISTS = ['summary', 'changed', 'matters', 'bull', 'bear', 'risks', 'ahead', 'reaction', 'against', 'portfolio', 'watch', 'gaps'] as const;
export type ListName = (typeof LISTS)[number];
export const KINDS = ['fact', 'worked_out', 'reading', 'unconfirmed', 'gap'] as const;
export type Kind = (typeof KINDS)[number];

const Said = z.strictObject({ kind: z.enum(KINDS), text: z.string(), items: z.array(z.string()) });
export type Said = z.infer<typeof Said>;
export type AnalystAnswer = Record<ListName, Said[]>;
const listsOf = (one: z.ZodType<Said>): z.ZodType<AnalystAnswer> => z.strictObject(Object.fromEntries(LISTS.map(l => [l, z.array(one)])) as Record<ListName, z.ZodArray<z.ZodType<Said>>>);

export const AnalystAnswer = listsOf(Said);
/** As it is sent with the call: at least one item each, which the API enforces. One that comes without any costs that statement alone. */
export const AnalystFormat = listsOf(Said.extend({ items: Said.shape.items.min(1) }));
