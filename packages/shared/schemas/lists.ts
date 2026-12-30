// Screen 28 (APP-228): the Owner's own lists of names. A list is only a way of looking.
import { z } from 'zod';
import { envelope, named } from './common.ts';

export const LIST_NAMES = 50, LIST_NAME = 40;
const version = z.int().min(1);
export const SavedList = z.strictObject({ id: z.string(), /** Goes up by one with every change. */ version, name: z.string(), names: z.array(z.strictObject({ ...named, held: z.boolean() })) });
export type SavedList = z.infer<typeof SavedList>;
export const SavedLists = z.strictObject({ ...envelope, /** In the order they were made. */ lists: z.array(SavedList), /** How many lists there may be. */ most: z.int(), /** The names pinned now, and how many can be. */ pinned: z.array(z.string()), slots: z.int() });
export type SavedLists = z.infer<typeof SavedLists>;

/** Plain text: no line breaks, nothing that can't be seen or that turns the text around. */
const name = z.string().trim().min(1).max(LIST_NAME).regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u);
const symbols = z.array(z.string().min(1).max(20)).max(LIST_NAMES).refine(s => new Set(s).size === s.length, 'a name stands in a list once');
export const NewList = z.strictObject({ name, symbols });
/** `version` is the one the change was made on: a list that was changed elsewhere since is not written over. */
export const ListChange = z.strictObject({ version, name, symbols });
export const ListRemoval = z.strictObject({ version });
