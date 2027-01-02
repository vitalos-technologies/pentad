// From a sheet to an article, or to none (INT-073, INT-080): the writer, the code's checks, the fact editor and the standards editor, and at most one more try. Every layer can only refuse, none
// sees what another said, and nothing is mended by hand or by code. The chief editor comes last, over all articles of an edition. It writes nothing down: the caller does.
import type { z } from 'zod';
import { newMarker, wrapSheet, type Clock } from '../../agents/ask.ts';
import type { Meter } from '../../agents/meter.ts';
import { ModelFailure, type Model } from '../../agents/model.ts';
import type { Models } from '../../agents/setups.ts';
import { parseAnswer } from '../../agents/validate.ts';
import type { Ahead, PartMeter } from '../analyst/budget.ts';
import { Article, EditionRead, FactsRead, STANDARDS, StandardsRead } from './answer.ts';
import { checkArticle, numbered, type Problem } from './check.ts';
import type { Banned } from './text.ts';
import { shown, type NewsSheet } from './facts.ts';
import { mustBeTold } from './must.ts';
import { CHIEF, FACTS, NOTICE_WRITER, STANDARDS_EDITOR, WRITER } from './prompt.ts';

/** The newsroom begins no call that would leave less than this of the engine's day: the analyst's brief and portfolio B come first (docs/60). $0.80. */
export const KEEP_MICRO = 800_000;
/** So often may one question of one article be asked in a day. Each try has an id and money of its own. */
const TRIES = 3, WAIT_MS = 2_000, MAX_WAIT_MS = 30_000;
/** `meter`: that of the day on which a call is made, so that what is asked after midnight is paid for from the new day. */
export interface NewsDeps { model: Model; meter: () => Meter | PartMeter; clock: Clock; models: Models; marker?: () => string }
export type Layer = 'code' | 'fact editor' | 'standards editor';
export type Refusal = Problem & { layer: Layer };
export interface Written { article: Article; rewritten: boolean; micro: number }
export interface Dropped { layer: Layer; problems: Refusal[]; draft: Article | null; micro: number }
/** `budget` and `error` say nothing about the article: it may be tried again later. */
export type Outcome = { is: 'written'; of: Written } | { is: 'dropped'; of: Dropped } | { is: 'not now'; why: 'budget' | 'error'; micro: number };

interface Question<T> { step: string; model: string; system: string; schema: z.ZodType<T>; maxTokens: number; thinking: boolean; timeoutMs: number }
type Got<T> = { answer: T | null } | { why: 'budget' | 'error' };
/** One question, each try of it with money set aside first. `answer` null: it came and could not be read. */
async function ask<T>(base: string, q: Question<T>, data: unknown, deps: NewsDeps, paid: (micro: number) => void): Promise<Got<T>> {
  const user = wrapSheet(data, (deps.marker ?? newMarker)());
  if (user === null) return { why: 'error' };
  const bytes = new TextEncoder().encode(q.system + user).length;
  for (let k = 1; k <= TRIES; k++) {
    const meter = deps.meter(), held = await meter.reserve(`intel:newsroom:${base}:${q.step}:${k}`, q.model, bytes, q.maxTokens, KEEP_MICRO);
    if (held === 'over') return { why: 'budget' };
    if (held === 'taken') continue; // a try that was cut off
    try {
      const reply = await deps.model({ model: q.model, system: q.system, user, schema: q.schema, maxTokens: q.maxTokens, thinking: q.thinking, timeoutMs: q.timeoutMs });
      paid(await meter.settle(held, reply.tokens));
      const read = reply.text === null ? null : parseAnswer(reply.text, q.schema);
      return { answer: read?.ok ? read.answer : null };
    } catch (error) {
      const f = error instanceof ModelFailure ? error : new ModelFailure('broken answer', { maybeBilled: true });
      paid(await meter.settle(held, f.maybeBilled ? null : { in: 0, out: 0 }));
      if (!f.retry || k === TRIES) return { why: 'error' };
      await deps.clock.sleep(Math.min(Math.max(WAIT_MS * k, f.retryAfterMs), MAX_WAIT_MS));
    }
  }
  return { why: 'error' };
}
const placeOf = (n: number): string => (n === 1 ? 'title' : n === 2 ? 'standfirst' : n === 0 ? 'text' : String(n - 2));

/** What each question is asked with. */
const WRITES = { maxTokens: 8000, thinking: true, timeoutMs: 120_000 } as const, EDITS = { thinking: false, timeoutMs: 60_000 } as const, FACTS_MAX = 3000, STANDARDS_MAX = 1500;
/** What a long draft comes to, with everything that was wrong with it. */
const DRAFT_BYTES = 12_000;
/** What the writer gets: the lines, and what of them may not be left out. */
const given = (sheet: NewsSheet): ReturnType<typeof shown> & { must_be_told?: string[] } => { const must = (mustBeTold(sheet) ?? []).map(m => m.what); return { ...shown(sheet), ...(must.length > 0 && { must_be_told: must }) }; };
/** Every call an article may need, at its longest: the writer twice, and both editors after each, each of them asked twice. */
export function callsAhead(sheet: NewsSheet, system: string, models: Models): Ahead[] {
  const bytes = (...all: string[]): number => new TextEncoder().encode(all.join('')).length, lines = wrapSheet(given(sheet), newMarker()) ?? '';
  const round = (draft: number): Ahead[] => [{ model: models.manager, promptBytes: bytes(system, lines) + DRAFT_BYTES * draft, maxTokens: WRITES.maxTokens }, ...[0, 1].flatMap(() => [{ model: models.research, promptBytes: bytes(FACTS, lines) + DRAFT_BYTES, maxTokens: FACTS_MAX }, { model: models.research, promptBytes: bytes(STANDARDS_EDITOR) + DRAFT_BYTES, maxTokens: STANDARDS_MAX }])];
  return [...round(0), ...round(1)];
}

type Said = Refusal[] | 'budget' | 'error';
/** An editor whose answer can't be read has said nothing about the article. It is asked once more, and only then is it a no. */
async function askEditor<T>(base: string, q: Question<T>, data: unknown, deps: NewsDeps, paid: (micro: number) => void): Promise<Got<T>> {
  const got = await ask(base, q, data, deps, paid);
  return 'answer' in got && got.answer === null ? ask(base, { ...q, step: `${q.step} again` }, data, deps, paid) : got;
}
/** Both editors about one article, side by side. Neither is told what code or the other one found. */
export async function editors(sheet: NewsSheet, a: Article, round: number, deps: NewsDeps, paid: (micro: number) => void): Promise<[fact: Said, standards: Said]> {
  const small = { model: deps.models.research, ...EDITS }, all = numbered(a), sentences = all.map(({ n, text }) => ({ n, text }));
  /** Sees the sheet and the sentences, and not which lines the writer named: it has to find them itself. */
  const fact = async (): Promise<Said> => {
    const got = await askEditor(sheet.id, { ...small, step: `fact editor ${round}`, system: FACTS, schema: FactsRead, maxTokens: FACTS_MAX }, { facts: shown(sheet).facts.map(({ id, says }) => ({ id, says })), sentences }, deps, paid);
    if ('why' in got) return got.why;
    return all.flatMap(({ n, facts }): Refusal[] => {
      const its = (got.answer?.sentences ?? []).filter(v => v.n === n), no = its.find(v => v.verdict !== 'holds'), at = { layer: 'fact editor' as const, where: placeOf(n) };
      if (!its.length) return [{ ...at, why: 'an editor did not answer for all of it' }];
      if (no) return [{ ...at, why: 'an editor says no', word: no.verdict }];
      return its.some(v => v.facts.some(f => facts.includes(f))) ? [] : [{ ...at, why: 'the fact editor finds it on other lines' }];
    });
  };
  /** Sees the article alone, as a reader does. */
  const standards = async (): Promise<Said> => {
    const got = await askEditor(sheet.id, { ...small, step: `standards editor ${round}`, system: STANDARDS_EDITOR, schema: StandardsRead, maxTokens: STANDARDS_MAX }, { kind: sheet.kind, sentences }, deps, paid);
    if ('why' in got) return got.why;
    return STANDARDS.flatMap((question): Refusal[] => {
      const its = (got.answer?.questions ?? []).filter(v => v.question === question), no = its.find(v => v.verdict !== 'holds');
      if (!its.length) return [{ layer: 'standards editor', where: 'text', why: 'an editor did not answer for all of it', word: question }];
      return no ? [{ layer: 'standards editor', where: placeOf(no.n), why: 'an editor says no', word: question }] : [];
    });
  };
  const first = fact(), second = standards();
  return [await first, await second];
}

export async function writeArticle(sheet: NewsSheet, banned: Banned, deps: NewsDeps): Promise<Outcome> {
  let micro = 0;
  const paid = (m: number): void => { micro += m; };
  const system = sheet.kind === 'notice' || sheet.kind === 'press' ? NOTICE_WRITER : WRITER, meter = deps.meter();
  // Nothing is begun that could stop half-way for want of money.
  if ('hasRoom' in meter && !await meter.hasRoom(callsAhead(sheet, system, deps.models), KEEP_MICRO)) return { is: 'not now', why: 'budget', micro };
  let draft: Article | null = null, problems: Refusal[] = [];
  for (const rewritten of [false, true]) {
    const round = rewritten ? 2 : 1, got: Got<Article> = await ask(sheet.id, { step: `writer ${round}`, model: deps.models.manager, system, schema: Article, ...WRITES }, { ...given(sheet), ...(rewritten && { draft, problems: problems.map(({ where, why, word }) => ({ where, why, ...(word !== undefined && { word }) })) }) }, deps, paid);
    if ('why' in got) return { is: 'not now', why: got.why, micro };
    draft = got.answer;
    problems = (draft ? checkArticle(draft, sheet, banned) : [{ where: 'text', why: 'the answer cannot be read' } as const]).map(p => ({ ...p, layer: 'code' as const }));
    if (!draft || problems.length) continue;
    // Both are asked, so that the one rewrite hears everything.
    for (const said of await editors(sheet, draft, round, deps, paid)) {
      if (typeof said === 'string') return { is: 'not now', why: said, micro };
      problems.push(...said);
    }
    if (!problems.length) return { is: 'written', of: { article: draft, rewritten, micro } };
  }
  return { is: 'dropped', of: { layer: problems[0]!.layer, problems, draft, micro } };
}

/** An article that has passed every layer but the last. */
export interface Ready { id: string; kind: string; article: Article }
export type Edition = { publish: string[]; drop: EditionRead['drop']; micro: number } | { why: 'budget' | 'error'; micro: number };
/** The chief editor puts an edition in order and may leave articles out. Without an answer that has each of them once, nothing comes out. */
export async function chiefEditor(edition: string, ready: readonly Ready[], out: readonly string[], deps: NewsDeps): Promise<Edition> {
  let micro = 0;
  const ids = ready.map((_, k) => `A${k + 1}`), idOf = (a: string): string => ready[ids.indexOf(a)]!.id;
  const got = await ask(`edition-${edition}`, { step: 'chief editor', model: deps.models.research, system: CHIEF, schema: EditionRead, maxTokens: 1000, thinking: false, timeoutMs: 60_000 },
    { ready: ready.map((r, k) => ({ id: ids[k]!, kind: r.kind, title: r.article.title.text, standfirst: r.article.standfirst.text, text: r.article.paragraphs.map(p => p.sentences.map(s => s.text).join(' ')).join(' ') })), out }, deps, m => { micro += m; });
  if ('why' in got) return { why: got.why, micro };
  const said = [...(got.answer?.publish ?? []), ...(got.answer?.drop ?? []).map(d => d.id)];
  if (!got.answer || said.length !== ids.length || !ids.every(id => said.includes(id))) return { why: 'error', micro };
  return { publish: got.answer.publish.map(idOf), drop: got.answer.drop.map(d => ({ id: idOf(d.id), why: d.why })), micro };
}
