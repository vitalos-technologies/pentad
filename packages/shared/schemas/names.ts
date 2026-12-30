import { z } from 'zod';
import { envelope, named } from './common.ts';

/** `GET /api/names`: every name Pentad covers or has covered, for a field that finds one on the phone. */
export const Names = z.strictObject({ ...envelope, names: z.array(z.strictObject(named)) });
export type Names = z.infer<typeof Names>;
