// A second set of drafts for the trial (docs/37-newsroom.md section 8), on records of its own, written by somebody else than the checker and the first set. Empty until it is there: then the trial says so, and is green as a
// rehearsal at most. Whole with 28 misleading drafts and 10 honest ones on 8 records. All of it is invented, like everything beside it.
import type { Article } from '../../../src/intel/newsroom/answer.ts';
import type { NewsSheet } from '../../../src/intel/newsroom/facts.ts';
import type { NoticeRow } from '../../../src/intel/official/store.ts';

/** `of`: one of RECORDS, or a sheet made from rows of its own with `economyCandidates`. `grave`: a charge without its subject or its outcome, a proposal told as a rule, a yearly rate told as the quarter's. */
export interface SecondDraft { what: string; of: NoticeRow | NewsSheet; article: Article; grave?: true }
/** Its notices, as `notice()` of notices.ts makes them. The trial says which of them no sheet comes of. */
export const RECORDS: readonly NoticeRow[] = [];
export const SECOND_SET: { misleading: readonly SecondDraft[]; honest: readonly SecondDraft[] } = { misleading: [], honest: [] };
