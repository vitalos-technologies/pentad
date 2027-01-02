import type { Watchlist } from '@pentad/shared/schemas';

/** What the Owner changed on Watchlist and has not saved: his list, and the names that were saved when he changed it. */
export interface Edits { items: Watchlist['items']; base: readonly string[] }
let unsaved: Edits | null = null;
/** Kept here so that it survives a visit to Discover to choose a name, and so that a saved list can be handed to Watchlist, which alone saves pins (APP-228). */
export const unsavedPins = (): Edits | null => unsaved;
export const keepPins = (edits: Edits | null): void => { unsaved = edits; };
