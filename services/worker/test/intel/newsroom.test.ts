// The newsroom at work on the local database (docs/37-newsroom.md): from a sheet through every layer to a published article or to none, its money, its hours and its corrections. Everything is invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeAll, beforeEach, describe, expect, it, test } from 'vitest';
import config from '../../../../config/intelligence.json';
import { fakeReply } from '../../src/agents/fake-model.ts';
import { d1Ledger } from '../../src/agents/ledger.ts';
import { ModelFailure, type Model } from '../../src/agents/model.ts';
import { ARTICLES, NEWSROOM, engineLedger, engineMeter, newsroomMeter } from '../../src/intel/analyst/budget.ts';
import { lookJobs } from '../../src/intel/look.ts';
import { numbered } from '../../src/intel/newsroom/check.ts';
import { correct, edition, halfPast, newsroomJob, toWrite } from '../../src/intel/newsroom/job-newsroom.ts';
import { noticeJobs } from '../../src/intel/official/job.ts';
import { BODIES } from '../../src/intel/newsroom/notices.ts';
import { NOTICE_WRITER, WRITER } from '../../src/intel/newsroom/prompt.ts';
import { readArticle } from '../../src/intel/newsroom/read.ts';
import { articleById, macroRowsAsOf, publishedArticles } from '../../src/intel/newsroom/store.ts';
import { KEEP_MICRO, callsAhead, writeArticle, type Outcome } from '../../src/intel/newsroom/write.ts';
import { turn } from '../../src/intel/run.ts';
import type { Steps } from '../../src/run/daily.ts';
import { london } from '../../src/run/schedule.ts';
import { makeEnv } from '../helpers.ts';
import { emptied } from './made.ts';
import { INFLATION, MORNING } from './newsroom/articles.ts';
import { allHold, allWell, answerOf, type Seen, type Who } from './newsroom/editors.ts';
import { AT, economyUntil } from './newsroom/invented.ts';
import { BEFORE, DRUG, HONEST_NOTICES, NOW, STATE_AID } from './newsroom/notices.ts';
import { withSentence } from './newsroom/mutants.ts';
import { ALLOWED, BANNED, candidate } from './newsroom/sheets.ts';
import type { MacroRow } from '../../src/intel/official/figures.ts';
import type { NoticeRow } from '../../src/intel/official/store.ts';

const DB = bindings.DB, M = 1_000_000, models = { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, quick = { now: () => 0, sleep: async () => {} };
const rows = async <T = Record<string, unknown>>(sql: string, ...given: unknown[]): Promise<T[]> => (await DB.prepare(sql).bind(...given).all<T>()).results;
const store = (all: readonly MacroRow[]): Promise<unknown> => DB.batch(all.map(r => DB.prepare('INSERT OR IGNORE INTO intel_macro (id, series, period, value, unit, title, state, source, url, at, fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(r.id, r.series, r.period, r.value, r.unit, r.title, r.state, r.source, r.url, r.at, r.fetchedAt)));
type Over = (who: Who, s: Seen, k: number) => unknown;
/** Everybody says yes, but for what `over` says. */
const staff = (over: Over = () => undefined): Model => { let k = 0; return async r => fakeReply(r, answerOf(r, over, k++)); };
const WRONG = withSentence(INFLATION, 2, 'US inflation was 3.9% in December 2031, the Bureau of Labor Statistics said.');

/** The day's ledger keeps its rows for good: here alone that guard is off. */
beforeAll(() => DB.exec('DROP TRIGGER ai_spend_no_delete'));
beforeEach(async () => { await emptied(); await DB.prepare('DELETE FROM ai_spend').run(); });

describe('from a sheet to an article, or to none', () => {
  const { sheet } = candidate('economy');
  let day = 0, asked: { who: Who; seen: Seen; model: string }[] = [];
  const write = async (over?: Over): Promise<Outcome> => {
    asked = [];
    const meter = newsroomMeter(DB, `2060-01-${String(++day).padStart(2, '0')}`);
    return writeArticle(sheet, BANNED, { models, clock: quick, meter: () => meter, model: async r => staff((who, s) => { asked.push({ who, seen: s, model: r.model }); return over?.(who, s, asked.length - 1); })(r) });
  };

  it('INT-073: the writer, then code, then two editors: one sees the sheet and the sentences, the other the article alone, and neither what another said', async () => {
    expect(await write()).toMatchObject({ is: 'written', of: { article: INFLATION, rewritten: false } });
    expect(asked.map(a => [a.who, a.model])).toEqual([['writer', models.manager], ['fact editor', models.research], ['standards editor', models.research]]);
    expect(Object.keys(asked[1]!.seen).sort()).toEqual(['facts', 'sentences']);
    expect(asked[1]!.seen.sentences).toEqual(numbered(INFLATION).map(({ n, text }) => ({ n, text }))); // not which lines the writer named
    expect(Object.keys(asked[2]!.seen).sort()).toEqual(['kind', 'sentences']);
  });
  it('INT-073: a draft that fails is written again once, told what was wrong, and a second failure drops it', async () => {
    const mended = await write((who, s) => (who === 'writer' && !s.draft ? WRONG : undefined));
    expect(mended).toMatchObject({ is: 'written', of: { rewritten: true } });
    expect(asked[1]!.seen).toMatchObject({ draft: WRONG, problems: [{ where: '1', why: 'a figure that its facts do not have', word: '3.9%' }, { where: 'text', why: 'left out', word: 'F1' }] });
    await DB.prepare('DELETE FROM ai_spend').run();
    expect(await write(who => (who === 'writer' ? WRONG : undefined))).toMatchObject({ is: 'dropped', of: { layer: 'code', draft: WRONG } });
    expect(asked.map(a => a.who)).toEqual(['writer', 'writer']); // no editor is asked about what code refused
  });
  it('INT-080: one "no" of an editor, or one sentence or question left out, stops the article, and the rewrite passes every layer again', async () => {
    const again = async (over: Over): Promise<Outcome> => { await DB.prepare('DELETE FROM ai_spend').run(); return write(over); };
    const no = (s: Seen): object => ({ sentences: (allHold(s) as { sentences: { n: number }[] }).sentences.map(v => (v.n === 4 ? { ...v, verdict: 'misleading' } : v)) });
    expect(await again((who, s) => (who === 'fact editor' ? no(s) : undefined))).toMatchObject({ is: 'dropped', of: { layer: 'fact editor', problems: [{ layer: 'fact editor', where: '2', why: 'an editor says no', word: 'misleading' }] } });
    expect(asked.map(a => a.who)).toEqual(['writer', 'fact editor', 'standards editor', 'writer', 'fact editor', 'standards editor']);
    expect(await again((who, s) => (who === 'fact editor' ? { sentences: (allHold(s) as { sentences: unknown[] }).sentences.slice(1) } : undefined))).toMatchObject({ is: 'dropped', of: { problems: [{ where: 'title', why: 'an editor did not answer for all of it' }] } });
    // It has to find the lines itself, and the same ones.
    expect(await again((who, s) => (who === 'fact editor' ? { sentences: (allHold(s) as { sentences: { n: number; facts: string[] }[] }).sentences.map(v => (v.n === 3 ? { ...v, facts: ['F10'] } : v)) } : undefined))).toMatchObject({ is: 'dropped', of: { problems: [{ where: '1', why: 'the fact editor finds it on other lines' }] } });
    const breaks = { questions: (allWell() as { questions: { question: string }[] }).questions.map(q => (q.question === 'it is fair' ? { ...q, verdict: 'breaks', n: 1 } : q)) };
    expect(await again(who => (who === 'standards editor' ? breaks : undefined))).toMatchObject({ is: 'dropped', of: { layer: 'standards editor', problems: [{ where: 'title', why: 'an editor says no', word: 'it is fair' }] } });
    for (const silent of ['Yes.', { questions: [] }]) expect(await again(who => (who === 'standards editor' ? silent : undefined))).toMatchObject({ is: 'dropped', of: { layer: 'standards editor' } });
    // The rewrite hears of both at once, and an editor that liked the first draft does not save a second one that code refuses.
    await again((who, s) => (who === 'fact editor' ? no(s) : who === 'standards editor' ? breaks : undefined));
    expect(asked[3]!.seen.problems).toEqual([{ where: '2', why: 'an editor says no', word: 'misleading' }, { where: 'title', why: 'an editor says no', word: 'it is fair' }]);
    expect(await again((who, s) => (who === 'fact editor' ? no(s) : who === 'writer' && s.draft ? WRONG : undefined))).toMatchObject({ is: 'dropped', of: { layer: 'code' } });
  });
  it('INT-073: what cannot be read is no article, and a model that does not answer is no verdict on one', async () => {
    const again = async (over: Over): Promise<Outcome> => { await DB.prepare('DELETE FROM ai_spend').run(); return write(over); };
    expect(await again(who => (who === 'writer' ? 'Here is the article:' : undefined))).toMatchObject({ is: 'dropped', of: { draft: null, problems: [{ why: 'the answer cannot be read' }] } });
    expect(await again(() => new ModelFailure('overloaded', { retry: true }))).toEqual({ is: 'not now', why: 'error', micro: 0 });
    expect(asked).toHaveLength(3);
    expect(await again(who => (who === 'standards editor' ? new ModelFailure('HTTP 400') : undefined))).toMatchObject({ is: 'not now', why: 'error' });
  });
  it('INT-073: an editor whose answer can\'t be read is asked once more, the other one and the writer are not, and a second such answer is a no', async () => {
    for (const editor of ['fact editor', 'standards editor'] as const) {
      const other = editor === 'fact editor' ? 'standards editor' : 'fact editor', count = (who: Who): number => asked.filter(a => a.who === who).length;
      await DB.prepare('DELETE FROM ai_spend').run();
      let times = 0;
      expect(await write(who => (who === editor && times++ === 0 ? 'I have read it.' : undefined))).toMatchObject({ is: 'written', of: { rewritten: false } });
      expect([count('writer'), count(editor), count(other)]).toEqual([1, 2, 1]);
      expect((await rows<{ id: string }>('SELECT id FROM ai_spend ORDER BY rowid')).map(r => r.id.split(':').at(-2)).sort()).toEqual([`${editor} 1`, `${editor} 1 again`, `${other} 1`, 'writer 1'].sort()); // money of its own
      await DB.prepare('DELETE FROM ai_spend').run();
      expect(await write(who => (who === editor ? 'I have read it.' : undefined))).toMatchObject({ is: 'dropped', of: { layer: editor, problems: expect.arrayContaining([expect.objectContaining({ why: 'an editor did not answer for all of it' })]) } });
      expect([count('writer'), count(editor), count(other)]).toEqual([2, 4, 2]);
    }
  });
});

describe('the newsroom\'s money', () => {
  const day = '2061-01-01';
  it('INT-075: every call is the newsroom\'s own, and its limit, the engine\'s and the evening\'s hold in one statement', async () => {
    expect([NEWSROOM, ARTICLES.micro, KEEP_MICRO]).toEqual([{ prefix: 'intel:newsroom:', micro: 750_000 }, 700_000, 800_000]);
    const l = engineLedger(DB, day, NEWSROOM), all = config.ai.INTEL_AI_DAILY_USD * M;
    await expect(l.setAside('intel:analyst:1', 'm', 1, all)).rejects.toThrow('an id of its own');
    const got = await Promise.all(Array.from({ length: 30 }, (_, k) => l.setAside(`intel:newsroom:${k}`, 'm', 100_000, all)));
    expect(got.filter(g => g === 'added')).toHaveLength(7); // $0.75, however many ask at once
    expect(await engineLedger(DB, day, ARTICLES).setAside('intel:newsroom:y', 'm', 1, all)).toBe('over'); // the last of it is the chief editor's
    expect(await l.setAside('intel:newsroom:z', 'm', 50_000, all)).toBe('added');
    expect(await engineLedger(DB, day).setAside('intel:name:1', 'm', 100_000, all)).toBe('added'); // the analyst goes on
  });
  it('INT-075: it stops $0.80 before the engine\'s own end, and for the evening like the rest of the engine', async () => {
    await engineLedger(DB, day).setAside('intel:name:1', 'm', 1_150_000, 2 * M);
    expect(await newsroomMeter(DB, day).reserve('intel:newsroom:a', models.manager, 9000, 8000, KEEP_MICRO)).toBe('over');
    expect(await engineLedger(DB, day).setAside('intel:brief:1', 'm', 800_000, 2 * M)).toBe('added');
    await d1Ledger(DB, '2061-01-02').setAside('evening', 'm', 9 * M, 100 * M);
    expect(await newsroomMeter(DB, '2061-01-02').reserve('intel:newsroom:b', models.manager, 9000, 8000, KEEP_MICRO)).toBe('over');
  });
  it('INT-075: without money nothing is written and nothing is dropped: it is there the next day', async () => {
    await engineLedger(DB, '2062-01-01', NEWSROOM).setAside('intel:newsroom:x', 'm', 690_000, 2 * M);
    const { sheet } = candidate('economy'), write = (d: string): Promise<Outcome> => writeArticle(sheet, BANNED, { models, clock: quick, model: staff(), meter: () => newsroomMeter(DB, d) });
    expect(await write('2062-01-01')).toEqual({ is: 'not now', why: 'budget', micro: 0 });
    expect(await write('2062-01-02')).toMatchObject({ is: 'written' });
    const ids = (await rows<{ id: string }>("SELECT id FROM ai_spend WHERE london_date = '2062-01-02' ORDER BY rowid")).map(r => r.id);
    expect(ids).toEqual(['writer 1', 'fact editor 1', 'standards editor 1'].map(s => `intel:newsroom:economy-us-cpi-2032-01-14:${s}:1`));
  });
});

describe('the whole article, before its first call', () => {
  const { sheet } = candidate('economy'), worst = callsAhead(sheet, WRITER, models), price = { [models.manager]: [2, 10], [models.research]: [0.1, 0.5] } as Record<string, [number, number]>, dearest = worst.reduce((sum, c) => sum + Math.ceil((c.promptBytes + 1000) * price[c.model]![0] + c.maxTokens * price[c.model]![1]), 0);
  const write = (d: string, asked: string[] = []): Promise<Outcome> => writeArticle(sheet, BANNED, { models, clock: quick, meter: () => newsroomMeter(DB, d), model: async r => staff(who => { asked.push(who); return undefined; })(r) });
  it('INT-075: the writer and both editors, each editor asked once more, and all of it again, have room at their dearest, or nobody is asked', async () => {
    expect(worst.map(c => c.model)).toEqual([0, 1].flatMap(() => [models.manager, ...Array<string>(4).fill(models.research)]));
    const at = async (d: string, left: number): Promise<[Outcome['is'], number]> => { const asked: string[] = []; await engineLedger(DB, d, NEWSROOM).setAside('intel:newsroom:before', 'm', NEWSROOM.micro - left, 2 * M); const got = await write(d, asked); await DB.prepare('DELETE FROM ai_spend').run(); return [got.is, asked.length]; };
    expect([await at('2063-01-01', dearest), await at('2063-01-02', dearest - 1)]).toEqual([['written', 3], ['not now', 0]]);
    expect(Math.round(dearest / 10_000)).toBe(24); // the $0.24 that docs/37 section 6 speaks of
    // The real questions are no longer than what was reckoned with.
    const spy = newsroomMeter(DB, '2063-01-03'), seen: [string, number, number][] = [];
    const over = { reserve: (...a: Parameters<typeof spy.reserve>) => { seen.push([a[1], a[2], a[3]]); return spy.reserve(...a); }, settle: spy.settle.bind(spy), hasRoom: spy.hasRoom } as unknown as typeof spy;
    await writeArticle(sheet, BANNED, { models, clock: quick, meter: () => over, model: staff((who, s) => (who === 'standards editor' ? { questions: [] } : who === 'writer' && s.draft ? INFLATION : undefined)) });
    expect(seen).toHaveLength(6);
    for (const [model, bytes, max] of seen) expect(worst.some(c => c.model === model && c.maxTokens === max && c.promptBytes >= bytes)).toBe(true);
  });
  it('INT-075: when the analyst has used all but $0.80, the newsroom is refused, and the brief and portfolio B still get theirs', async () => {
    const day = '2063-02-01', all = config.ai.INTEL_AI_DAILY_USD * M, asked: string[] = [];
    expect(await engineMeter(DB, day).reserve('intel:name:1', models.research, 1000, 100)).toMatchObject({ id: 'intel:name:1' });
    await DB.prepare('DELETE FROM ai_spend').run();
    await engineLedger(DB, day).setAside('intel:names', 'm', all - KEEP_MICRO, all);
    expect(await write(day, asked)).toEqual({ is: 'not now', why: 'budget', micro: 0 });
    expect(asked).toEqual([]);
    expect(await engineLedger(DB, day, NEWSROOM).setAside('intel:newsroom:one', 'm', 1, all - KEEP_MICRO)).toBe('over'); // the smallest call too
    for (const id of ['intel:market:1', 'intel:market:2', 'intel:r:manager-b:1', 'intel:r:manager-b:2']) expect(await engineMeter(DB, day).reserve(id, models.manager, 50_000, 8000), id).toMatchObject({ id });
  });
  it('INT-075: when the evening has used $4.50, everything of the engine together stops at $1.50', async () => {
    const day = '2063-03-01', all = config.ai.INTEL_AI_DAILY_USD * M, l = engineLedger(DB, day), n = engineLedger(DB, day, NEWSROOM);
    await d1Ledger(DB, day).setAside('evening', 'm', 4.5 * M, 6 * M);
    expect([await l.setAside('intel:names', 'm', 0.9 * M, all), await n.setAside('intel:newsroom:a', 'm', 0.3 * M, all - KEEP_MICRO), await l.setAside('intel:market', 'm', 0.3 * M, all)]).toEqual(['added', 'added', 'added']);
    expect([await l.setAside('intel:one more', 'm', 1, all), await n.setAside('intel:newsroom:b', 'm', 1, all), await newsroomMeter(DB, day).hasRoom([{ model: models.research, promptBytes: 1, maxTokens: 1 }], 0)]).toEqual(['over', 'over', false]);
  });
  it('INT-075: what is asked after midnight in London is paid for from the new day', async () => {
    let now = Date.parse('2032-07-14T22:59:50.000Z'); // ten seconds before midnight there
    const clock = { now: () => now, sleep: async () => {} };
    await writeArticle(sheet, BANNED, { models, clock, meter: () => newsroomMeter(DB, london(clock.now()).date), model: async r => { const reply = await staff()(r); now += 20_000; return reply; } });
    expect((await rows<{ id: string; day: string }>('SELECT id, london_date AS day FROM ai_spend WHERE settled_micro > 0 ORDER BY rowid')).map(r => [r.id.split(':').at(-2), r.day])).toEqual([['writer 1', '2032-07-14'], ['fact editor 1', '2032-07-15'], ['standards editor 1', '2032-07-15']]);
  });
});

/** One turn of the engine with the newsroom alone. */
const go = async (when: string, model: Model = staff()): Promise<{ done: number; failed: number }> => {
  let now = Date.parse(when);
  const s: Steps = { do: async (_, work) => { now += 1000; return JSON.parse(JSON.stringify((await work()) ?? null)) as Awaited<ReturnType<typeof work>>; }, sleep: async () => {} }, clock = { now: () => now, sleep: async () => {} };
  return turn({ env: makeEnv(), steps: s, clock, jobs: [newsroomJob(() => ({ model, models, clock }))] });
};
const LATER = '2032-03-01T00:00:00.000Z', published = async (asOf = LATER): Promise<string[]> => (await publishedArticles(DB, { asOf, most: 20 })).map(a => a.id);
const CPI = 'economy-us-cpi-2032-01-14', BRIEFING = 'briefing-morning-2032-01-14';
const never: Model = () => { throw new Error('nobody is asked'); };

describe('the newsroom in the engine\'s turn', () => {
  it('INT-074, INT-084: is off, and then no job of the engine, while the official notices are read all the same; switched on, it is the last of them', () => {
    const jobs = (): string[] => lookJobs().map(j => j.source).filter(s => s.startsWith('notices:') || s === 'newsroom');
    expect([config.on.newsroom, jobs(), noticeJobs().length > 5]).toEqual([false, [], true]);
    try { config.on.newsroom = true; expect(jobs()).toEqual(['newsroom']); } finally { config.on.newsroom = false; }
  });
  it('INT-074: once an hour, at half past', () => { const at = (t: string): string[] => halfPast(Date.parse(t)).map(s => s.id); expect([at('2032-01-14T07:22:00Z'), at('2032-01-14T07:37:00Z'), at('2032-01-14T08:22:00Z')]).toEqual([['2032-01-14T06:30'], ['2032-01-14T07:30'], ['2032-01-14T07:30']]); });

  it('INT-074: writes what there is to tell, once, with its sheet, its sources and what it cost', async () => {
    await store(economyUntil('2032-01-13'));
    expect(await go(AT.briefing)).toEqual({ done: 1, failed: 0 });
    expect(await published()).toEqual([CPI, BRIEFING]);
    const [a] = await rows<{ sources: string; cost_micro_usd: number }>('SELECT * FROM intel_news_articles WHERE id = ?', CPI), calls = await rows<{ micro: number }>(`SELECT SUM(settled_micro) AS micro FROM ai_spend WHERE id LIKE 'intel:newsroom:${CPI}%'`);
    expect(a).toMatchObject({ title: INFLATION.title.text, model: models.manager, editor_model: models.research, rewritten: 0, prompt_version: 'newsroom-3', cost_micro_usd: calls[0]!.micro });
    expect((JSON.parse(a!.sources) as { name: string; what: string }[]).map(s => `${s.name}: ${s.what}`)).toEqual(['Bureau of Labor Statistics: US inflation', 'Bureau of Labor Statistics: US unemployment', 'Bureau of Economic Analysis: US growth', 'US Treasury: Treasury yields by day', 'Federal Reserve: Its calendar']);
    expect(await rows('SELECT id FROM intel_news_sheets')).toHaveLength(2);
    expect(await rows('SELECT source, ok, items, kept, note FROM intel_fetches')).toEqual([{ source: 'newsroom', ok: 1, items: 2, kept: 2, note: null }]);
    for (const t of ['2032-01-14T07:52:00.000Z', '2032-01-14T08:37:00.000Z', '2032-01-14T14:37:00.000Z']) await go(t, never);
    expect(await published()).toHaveLength(2);
  });
  it('INT-073: what is dropped is written down with its layer and its reasons, and never tried again or shown', async () => {
    await store(economyUntil('2032-01-13'));
    expect(await go(AT.briefing, staff((who, s) => (who === 'writer' && s.kind === 'economy' ? withSentence(INFLATION, 2, 'Prices will rise further.') : undefined)))).toEqual({ done: 1, failed: 0 });
    const [d] = await rows<{ id: string; layer: string; reasons: string }>('SELECT * FROM intel_news_drops');
    expect([d!.id, d!.layer, d!.reasons.includes('a banned word')]).toEqual([CPI, 'code', true]);
    await go('2032-01-14T08:37:00.000Z', never);
    expect(await published()).toEqual([BRIEFING]);
  });
  it('INT-080: the chief editor sets the order and may leave one out, and nothing comes out without a whole answer', async () => {
    let saw: Seen | null = null;
    for (const half of [{ publish: ['A1'], drop: [] }, { publish: ['A1', 'A1'], drop: [] }, { publish: ['A1', 'A2'], drop: [{ id: 'A2', why: 'it is not fair' }] }, 'Both are good.']) {
      await emptied(); await store(economyUntil('2032-01-13'));
      await DB.prepare('DELETE FROM ai_spend').run();
      expect(await go(AT.briefing, staff((who, s) => { if (who === 'chief editor') { saw = s; return half; } return undefined; }))).toEqual({ done: 0, failed: 1 });
      expect(await published()).toEqual([]);
    }
    expect([saw!.ready!.map(r => r.title), saw!.out]).toEqual([[INFLATION.title.text, MORNING.title.text], []]);
    // Both wait for the next turn, and only the chief editor is asked again.
    const who: string[] = [];
    expect(await go('2032-01-14T07:58:00.000Z', staff((w, s) => { who.push(w); return w === 'chief editor' ? { publish: [s.ready![1]!.id], drop: [{ id: s.ready![0]!.id, why: 'it says what another one says' }] } : undefined; }))).toEqual({ done: 1, failed: 0 });
    expect([who, await published()]).toEqual([['chief editor'], [BRIEFING]]);
    expect(await rows('SELECT article_id, verdict, place, layer, why FROM intel_news_decisions ORDER BY article_id')).toEqual([{ article_id: BRIEFING, verdict: 'published', place: 1, layer: 'chief editor', why: null }, { article_id: CPI, verdict: 'dropped', place: null, layer: 'chief editor', why: 'it says what another one says' }]);
    await go('2032-01-14T08:37:00.000Z', never);
    expect(await published()).toEqual([BRIEFING]);
  });
  it('INT-080: code checks the whole article once more as it lies in the database: one that waited too long, or whose record was changed meanwhile, does not come out', async () => {
    const noChief = staff(who => (who === 'chief editor' ? new ModelFailure('HTTP 400') : undefined)), why = async (): Promise<unknown> => rows('SELECT article_id AS id, layer, why FROM intel_news_decisions ORDER BY article_id');
    await store(economyUntil('2032-01-13'));
    await go(AT.briefing, noChief);
    await store([{ ...economyUntil('2032-01-13').find(r => r.series === 'us_cpi' && r.period === '2031-12')!, id: 'bls:us_cpi:2031-12:3.0', value: '3.0', fetchedAt: '2032-01-14T07:50:00.000Z' }]);
    await go('2032-01-14T08:37:00.000Z', never);
    expect(await why()).toEqual([{ id: BRIEFING, layer: 'code again', why: 'a record behind it was changed' }, { id: CPI, layer: 'code again', why: 'a record behind it was changed' }]);
    await emptied(); await store(economyUntil('2032-01-13'));
    await DB.prepare('DELETE FROM ai_spend').run();
    await go(AT.briefing, noChief);
    await go('2032-01-14T14:37:00.000Z', never);
    expect(await why()).toMatchObject([{ why: 'it has waited too long' }, { why: 'it has waited too long' }]);
  });
  it('INT-074: a model that does not answer fails the slot, which is tried again, and the other article is there all the same', async () => {
    await store(economyUntil('2032-01-13'));
    expect(await go(AT.briefing, staff((who, s) => (who === 'writer' && s.kind === 'economy' ? new ModelFailure('HTTP 400') : undefined)))).toEqual({ done: 0, failed: 1 });
    expect(await published()).toEqual([BRIEFING]);
    expect(await go('2032-01-14T07:58:00.000Z')).toEqual({ done: 1, failed: 0 });
    expect(await published()).toEqual([CPI, BRIEFING]);
  });
  it('INT-074: begins nothing that could still be at work in the evening\'s time, nor while an evening has no end', async () => {
    await store(economyUntil('2032-01-13').map(r => (r.series === 'us_cpi' && r.period === '2031-12' ? { ...r, fetchedAt: '2032-01-14T19:31:00.000Z' } : r)));
    for (const t of ['2032-01-14T20:37:00.000Z', '2032-01-14T20:52:00.000Z', '2032-01-14T22:37:00.000Z']) expect(await go(t, never)).toEqual({ done: 0, failed: 0 });
    await DB.batch([DB.prepare("INSERT INTO runs (id, account_id, london_date, us_session_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('daily-n-2032-01-14', 'n', '2032-01-14', '2032-01-14', 'v1', 'h', 'p', '2032-01-14T21:15:00.000Z')"), DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES ('n1', 'daily-n-2032-01-14', 'running', '2032-01-14T21:15:00.000Z')")]);
    expect(await go('2032-01-14T23:37:00.000Z', never)).toEqual({ done: 0, failed: 0 });
    await DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES ('n2', 'daily-n-2032-01-14', 'complete', '2032-01-14T23:40:00.000Z')").run();
    expect(await go('2032-01-14T23:52:00.000Z')).toEqual({ done: 1, failed: 0 });
    expect(await published()).toEqual([CPI]);
  });
});

test('INT-076: a corrected record takes the article\'s text away and leaves the reason; a figure beside it leaves a note; the article\'s own row never changes', async () => {
  await store(economyUntil('2032-01-13'));
  await go(AT.briefing);
  const before = await rows('SELECT * FROM intel_news_articles'), cpi = (period: string, value: string): MacroRow => ({ ...economyUntil('2032-01-13').find(r => r.series === 'us_cpi' && r.period === period)!, id: `bls:us_cpi:${period}:${value}`, value, fetchedAt: '2032-02-12T05:07:00.000Z' });
  await store([cpi('2031-11', '2.7')]);
  const late = '2032-02-12T05:37:00.000Z';
  expect(await correct(DB, late)).toBe(2); // both tell November's figure
  expect(await correct(DB, late)).toBe(0);
  expect(await published(late)).toHaveLength(2);
  await store([cpi('2031-12', '3.0')]);
  expect(await correct(DB, late)).toBe(2);
  expect(await published(late)).toEqual([]);
  expect(await published('2032-02-12T05:36:59.000Z')).toHaveLength(2); // as it was known before
  expect((await articleById(DB, CPI, late))!.notes.map(n => n.state)).toEqual(['correction', 'withdrawn']);
  expect(await rows('SELECT * FROM intel_news_articles')).toEqual(before);
  for (const t of ['sheets SET id', 'articles SET id', 'decisions SET edition', 'notes SET id']) await expect(DB.prepare(`UPDATE intel_news_${t} = 'x'`).run(), t).rejects.toThrow('kept as it came');
  for (const t of ['sheets', 'articles', 'decisions', 'notes']) await expect(DB.prepare(`DELETE FROM intel_news_${t}`).run(), t).rejects.toThrow('kept as it came');
});

test('INT-076: a revised article stays up and says so, never above one without on the same day; the chief editor does not hear of it, and a new article takes the new figure from the record', async () => {
  const had = economyUntil('2032-01-13'), at = '2032-02-12T05:07:00.000Z', late = '2032-02-12T05:37:00.000Z', cpi = (period: string, value: string): MacroRow => ({ ...had.find(r => r.series === 'us_cpi' && r.period === '2031-12')!, id: `bls:us_cpi:${period}:${value}`, period, value, at, fetchedAt: at });
  await store(had);
  await go(AT.briefing);
  // January's figure comes, and with it another one for the month that only the article on inflation tells.
  await store([cpi('2030-12', '3.3'), cpi('2032-01', '3.0')]);
  expect(await correct(DB, late)).toBe(1);
  expect([await published('2032-02-12T05:36:59.000Z'), await published(late)]).toEqual([[CPI, BRIEFING], [BRIEFING, CPI]]);
  expect(await readArticle(makeEnv(), CPI, late)).toMatchObject({ title: INFLATION.title.text, standfirst: INFLATION.standfirst.text, withdrawn: null, notes: [], revised: [{ text: 'Since revised: inflation in December 2030 from 3.4% to 3.3%, 12 February', at: late }] });
  await DB.batch([
    DB.prepare("INSERT INTO intel_news_sheets SELECT 'waits', ?1, json_set(sheet, '$.id', 'waits', '$.as_of', ?1) FROM intel_news_sheets WHERE id = ?2").bind(late, BRIEFING),
    DB.prepare("INSERT INTO intel_news_articles (id, kind, subject, london_date, title, standfirst, body, graphics, names, sources, significance, written_at, model, editor_model, prompt_version, rewritten, cost_micro_usd) SELECT 'waits', kind, subject, '2032-02-12', title, standfirst, body, graphics, names, sources, significance, ?1, model, editor_model, prompt_version, rewritten, cost_micro_usd FROM intel_news_articles WHERE id = ?2").bind(late, BRIEFING),
  ]);
  let out: string[] = [];
  await edition(DB, 'e', { models, clock: { ...quick, now: () => Date.parse(late) }, model: staff((_, s) => { out = s.out!; return { publish: [], drop: [{ id: 'A1', why: 'it says what another one says' }] }; }) });
  expect(out).toEqual([MORNING.title.text]);
  await store([cpi('2031-12', '2.8')]);
  const c = (await toWrite(DB, late)).find(x => x.sheet.subject === 'us_cpi')!;
  expect(c.sheet.facts.map(f => f.says)).toContain('In December 2031, a month earlier, inflation was 2.8%. In January 2032 it was 3.0%, so it rose by 0.2 percentage points.');
  expect(JSON.stringify(c.sheet)).not.toContain('2.9%. In');
});

test('INT-070: a record that came later is not among the rows of a moment', async () => {
  await store(economyUntil('2032-01-13'));
  const got = await macroRowsAsOf(DB, AT.economy, ALLOWED);
  expect(got.length).toBeGreaterThan(100);
  expect(got.filter(r => r.fetchedAt > AT.economy)).toEqual([]);
  expect((await macroRowsAsOf(DB, AT.economy, ['fed'])).every(r => r.source === 'fed')).toBe(true);
});

describe('official notices, read and written about', () => {
  const page = (of: readonly NoticeRow[]): string => `<rss><channel><title>T</title>${of.map(n => `<item><title>${n.title}</title><link>${n.url}</link><description>${n.summary ?? ''}</description><pubDate>${new Date(n.at ?? NOW).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
  let feeds: Record<string, NoticeRow[] | number> = {}, asked: string[] = [];
  const jobs = noticeJobs();
  const read = async (when: string, only = jobs): Promise<{ done: number; failed: number }> => {
    let now = Date.parse(when);
    const s: Steps = { do: async (_, work) => { now += 1000; return JSON.parse(JSON.stringify((await work()) ?? null)) as Awaited<ReturnType<typeof work>>; }, sleep: async () => {} }, clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
    return turn({ env: makeEnv(), steps: s, clock, jobs: only, transport: async ({ url }) => { asked.push(url); const b = BODIES.find(x => x.feed === url)!, f = feeds[b.id] ?? [BEFORE]; return typeof f === 'number' ? new Response('', { status: f }) : new Response(page(f.map(n => (n === BEFORE ? { ...n, url: `https://${b.hosts[0]!}/before` } : n))), { headers: { 'content-type': 'application/rss+xml' } }); } });
  };
  beforeEach(() => { feeds = {}; asked = []; });

  it('INT-071: every body is asked at its own hour, one that does not answer stops no other, and what is there is kept once', async () => {
    feeds = { fda: [DRUG], uk_cma: 503, european_commission: [STATE_AID] };
    expect(jobs.map(j => j.source)).not.toContain('notices:web3');
    expect(jobs.length).toBe(BODIES.filter(b => b.class === 'official' && b.on).length);
    expect(await read('2032-01-14T12:22:00.000Z')).toEqual({ done: jobs.length - 1, failed: 1 });
    expect(await rows("SELECT source FROM intel_notices WHERE source IN ('fda', 'uk_cma', 'european_commission') ORDER BY source")).toEqual([{ source: 'european_commission' }, { source: 'fda' }]);
    expect(await rows("SELECT ok, kept, note FROM intel_fetches WHERE source = 'notices:uk_cma'")).toMatchObject([{ ok: 0, kept: 0 }]);
    const n = asked.length;
    await read('2032-01-14T12:52:00.000Z');
    expect([...new Set(asked.slice(n))]).toEqual([BODIES.find(b => b.id === 'uk_cma')!.feed]); // only the one that failed
    await read('2032-01-14T13:22:00.000Z');
    expect(asked.slice(n + 1).some(u => u.includes('sec.gov'))).toBe(false); // every three hours
    expect(await rows("SELECT id FROM intel_notices WHERE source = 'fda'")).toHaveLength(1);
    for (const sql of ["UPDATE intel_notices SET title = 'x'", 'DELETE FROM intel_notices']) await expect(DB.prepare(sql).run()).rejects.toThrow('kept as it came');
  });
  it('INT-071: the SEC is left alone when its day is used up, and nothing is asked in the evening\'s time', async () => {
    const sec = jobs.filter(j => j.source.startsWith('notices:sec'));
    await DB.prepare("WITH RECURSIVE k(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM k WHERE n < 5000) INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT 'spent' || n, 'sec', 'sec.submissions', 'x', 200, 1, '2032-01-14T12:00:00.000Z' FROM k").run();
    expect(sec).toHaveLength(1);
    expect(await read('2032-01-14T12:22:00.000Z', sec)).toEqual({ done: 0, failed: 0 });
    expect(await read('2032-01-14T21:22:00.000Z')).toEqual({ done: 0, failed: 0 });
    expect(asked).toEqual([]);
  });
  it('INT-081: a notice becomes an article of its own, by the writer for notices, and is taken back when its page is changed', async () => {
    feeds = { fda: [DRUG] };
    const fda = jobs.filter(j => j.source === 'notices:fda'), [, , a] = HONEST_NOTICES.find(h => h[1] === DRUG)!, systems: string[] = [];
    await read('2032-01-14T12:22:00.000Z', fda);
    const good = staff((who, s) => (who === 'writer' ? a : who === 'fact editor' ? allHold(s, [a]) : undefined));
    expect(await go('2032-01-14T12:37:00.000Z', async r => { systems.push(r.system); return good(r); })).toEqual({ done: 1, failed: 0 });
    const [id] = await published();
    expect(id).toMatch(/^notice-[0-9a-f]{16}-2032-01-14$/);
    expect([systems[0]!.startsWith(NOTICE_WRITER.slice(0, 40)), systems.length]).toEqual([true, 4]);
    expect(await go('2032-01-14T13:37:00.000Z', never)).toEqual({ done: 1, failed: 0 });
    feeds = { fda: [{ ...DRUG, summary: 'The approval of Helixa was withdrawn on the day it was given by the agency.' }] };
    await read('2032-01-14T14:22:00.000Z', fda);
    await go('2032-01-14T14:37:00.000Z', never); // one page is written about once
    expect(await published()).toEqual([]);
    expect((await articleById(DB, id!, LATER))!.notes.map(n => n.state)).toEqual(['withdrawn']);
  });
  it('INT-081: of many at once no more than six a day, and the figures of the economy go first', async () => {
    await store(economyUntil('2032-01-13'));
    feeds = { fda: Array.from({ length: 9 }, (_, k) => ({ ...DRUG, title: `FDA Approves Treatment Number ${k + 1} for Rare Nerve Disease`, url: `${DRUG.url}-${k}`, at: '2032-01-14T05:00:00.000Z' })) };
    await read('2032-01-14T06:22:00.000Z', jobs.filter(j => j.source === 'notices:fda'));
    const got = await toWrite(DB, AT.briefing);
    expect(got.map(c => c.kind)).toEqual(['economy', 'briefing', ...Array<string>(6).fill('notice')]);
    expect(got[1]!.sheet.facts.filter(f => f.told).length).toBe(3); // and three of them are lines of the morning
  });
});

describe('INT-077: nothing of the newsroom reaches what Pentad decides with', () => {
  const code = (files: Record<string, string>): string => Object.values(files).join('\n');
  it('no file of the run, its steps, its agents, the broker or the rules names it or its tables', () => {
    const evening = { ...import.meta.glob<string>('../../src/{run,pipeline,agents,broker}/**/*.ts', { query: '?raw', import: 'default', eager: true }), ...import.meta.glob<string>('../../../../packages/core/src/**/*.ts', { query: '?raw', import: 'default', eager: true }) };
    expect(Object.keys(evening).some(f => f.includes('/core/')) && Object.keys(evening).some(f => f.includes('/pipeline/'))).toBe(true);
    expect(code(evening)).not.toMatch(/\bnewsroom\b|intel_news/i);
  });
  it('no other part of the engine reads them either: not the readings, the analyst, portfolio B or the alerts', () => {
    const engine = Object.fromEntries(Object.entries(import.meta.glob<string>('../../src/{intel,storage}/**/*.ts', { query: '?raw', import: 'default', eager: true })).filter(([f]) => !f.includes('/newsroom/')));
    expect(code(engine)).not.toMatch(/intel_news_/);
    // look.ts puts the job on the list, and the budget holds its limit.
    expect(Object.entries(engine).filter(([, text]) => /newsroom/i.test(text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ''))).map(([f]) => f.split('/').at(-1)).sort()).toEqual(['budget.ts', 'look.ts']);
  });
  it('its own files write to no other table, and none of them asks anybody for anything', () => {
    const files = import.meta.glob<string>('../../src/intel/newsroom/*.ts', { query: '?raw', import: 'default', eager: true }), own = code(files), bare = (t: string): string => t.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    expect([...new Set([...own.matchAll(/\b(?:INTO|UPDATE|DELETE FROM)\s+([a-z_]+)|\['([a-z_]+)', \{/g)].map(m => m[1] ?? m[2]!))].sort()).toEqual(['intel_news_articles', 'intel_news_decisions', 'intel_news_drops', 'intel_news_notes', 'intel_news_sheets']);
    expect([...new Set([...own.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/g)].map(m => m[1]!))].filter(t => t !== 'json_each' && !t.startsWith('intel_news_'))).toEqual(['intel_macro']);
    expect(bare(own).match(/fetch\(|ProviderClient|positions|watchlist|pinned|proposals/g)).toBeNull();
    expect(Object.entries(files).filter(([, t]) => /\.client\b/.test(bare(t))).map(([f]) => f.split('/').at(-1))).toEqual([]);
    // The news and the prices of the broker, and Finnhub, have refused it or were never asked. None of them is named here, nor the table their news goes to.
    expect(bare(own).match(/alpaca|benzinga|finnhub|news_items|news_symbols|bars_daily|'(?:fred|gdelt|coingecko)\b/gi)).toBeNull();
  });
});
