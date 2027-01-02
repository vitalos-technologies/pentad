// What the newsroom's models give back (INT-072, INT-073). The writer names for every sentence the lines it rests on. The three editors can only pick from fixed lists: what one of them
// might write in its own words has nowhere to go.
import { z } from 'zod';

const Sentence = z.strictObject({ text: z.string().min(1).max(600), facts: z.array(z.string().max(8)).max(8) });
export const Article = z.strictObject({ title: Sentence, standfirst: Sentence, paragraphs: z.array(z.strictObject({ sentences: z.array(Sentence).min(1).max(8) })).min(1).max(10) });
export type Article = z.infer<typeof Article>;
export type Sentence = z.infer<typeof Sentence>;

const text = z.string().max(24);
/** The fact editor: for every sentence whether its lines bear it out, and which ones. */
export const DOUBTS = ['holds', 'not on the sheet', 'wrong figure', 'wrong time', 'wrong direction', 'a cause', 'an opinion', 'advice', 'surer than the sheet', 'misleading'] as const;
export const FactsRead = z.strictObject({ sentences: z.array(z.strictObject({ n: z.int().min(1).max(100), verdict: z.enum(DOUBTS), facts: z.array(text).max(8) })).max(100) });
/** The standards editor: every question of this list, once. */
export const STANDARDS = ['the headline is no stronger than the text', 'the standfirst is no stronger than the text', 'it is fair', 'it gives no advice', 'it makes no forecast', 'it touches no held topic', 'its tone is calm', 'what others said is told as theirs'] as const;
export const StandardsRead = z.strictObject({ questions: z.array(z.strictObject({ question: z.enum(STANDARDS), verdict: z.enum(['holds', 'breaks']), /** The sentence it is about, or 0. */ n: z.int().min(0).max(100) })).max(20) });
/** The chief editor: each article once, in the order they are to stand, or dropped. */
export const DROPPED = ['it says what another one says', 'it is not worth telling', 'it is not fair', 'it touches a held topic', 'it is surer than it should be'] as const;
export const EditionRead = z.strictObject({ publish: z.array(text).max(20), drop: z.array(z.strictObject({ id: text, why: z.enum(DROPPED) })).max(20) });
export type EditionRead = z.infer<typeof EditionRead>;
