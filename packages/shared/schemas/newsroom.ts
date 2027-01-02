// The newsroom's articles (docs/37-newsroom.md, ADR-042). Screen 77. Every figure in a graphic was put there by code from the article's own facts.
import { z } from 'zod';
import { envelope, named, time } from './common.ts';

export const ArticleKind = z.enum(['economy', 'ahead', 'briefing', 'week', 'notice', 'press']);
export type ArticleKind = z.infer<typeof ArticleKind>;
/** `after`: the paragraph it stands behind, from 0. */
const drawn = { after: z.int().min(0), title: z.string(), source: z.string() };
export const Graphic = z.discriminatedUnion('is', [
  /** One figure and what it is set against. */
  z.strictObject({ is: z.literal('big'), ...drawn, figure: z.string(), label: z.string(), than: z.array(z.strictObject({ label: z.string(), text: z.string() })).max(3) }),
  /** The same things at two times. */
  z.strictObject({ is: z.literal('pair'), ...drawn, before: z.string(), now: z.string(), rows: z.array(z.strictObject({ label: z.string(), before: z.string(), now: z.string(), way: z.enum(['up', 'down', 'same']) })).min(1).max(6) }),
  /** One measure over time. `value` only says how long a bar is; the text beside it is the figure. */
  z.strictObject({ is: z.literal('bars'), ...drawn, rows: z.array(z.strictObject({ label: z.string(), value: z.number(), text: z.string() })).min(2).max(13) }),
  /** What is due. */
  z.strictObject({ is: z.literal('days'), ...drawn, rows: z.array(z.strictObject({ at: time, what: z.string(), source: z.string() })).min(1).max(6) }),
]);
export type Graphic = z.infer<typeof Graphic>;

/** An article as a list shows it. `path` is its address inside the app. `cover` is all the drawn picture is made of. */
export const ArticleCard = z.strictObject({ id: z.string(), kind: ArticleKind, source: z.literal('Pentad'), names: z.array(z.string()), published_at: time, title: z.string(), standfirst: z.string(), cover: z.strictObject({ kind: ArticleKind, seed: z.string() }), path: z.string().regex(/^\/news\/[\w.-]+$/) });
export type ArticleCard = z.infer<typeof ArticleCard>;
const Note = z.strictObject({ text: z.string(), at: time });
/** 77: one article. `withdrawn`: a record behind it was corrected, so the text is gone and the reason stands in its place. */
export const NewsArticle = z.strictObject({
  ...envelope, ...ArticleCard.shape, names: z.array(z.strictObject(named)), paragraphs: z.array(z.string()), graphics: z.array(Graphic),
  sources: z.array(z.strictObject({ name: z.string(), what: z.string(), url: z.url({ protocol: /^https$/ }), at: time })),
  /** What the sources ask to stand with their words or figures (INT-012). */
  credits: z.array(z.strictObject({ text: z.string(), url: z.url({ protocol: /^https$/ }) })), /** What its office revised with a later release. */ revised: z.array(Note), notes: z.array(Note), withdrawn: Note.nullable(), more: z.array(ArticleCard).max(5),
});
export type NewsArticle = z.infer<typeof NewsArticle>;
