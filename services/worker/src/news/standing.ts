// How the news page's own sources stood when they were asked last, for Sources (APP-299, CMP-015). The page leaves one that gave nothing out without a word, so it is
// said here. Only the copies are read: nobody is asked, and nothing that a source said leaves this file.
import type { IntelSources } from '@pentad/shared/schemas';
import setting from '../../../../config/news-by-day.json';
import type { Env } from '../env.ts';
import { screenFile } from '../storage/screen-files.ts';
import { KEPT_BY_DAY } from './by-day.ts';
import { KEPT, OUTLETS, type Copy, type Outlet } from './kept.ts';

export async function headlineSources({ RAW }: Pick<Env, 'RAW'>, listed: readonly Pick<Outlet, 'id' | 'name'>[] = OUTLETS.filter(o => o.on)): Promise<IntelSources['headlines']> {
  const [alpaca, outlets] = await Promise.all([screenFile<Pick<Copy, 'at' | 'tried'>>(RAW, KEPT_BY_DAY), screenFile<Partial<Record<string, Copy>>>(RAW, KEPT)]);
  const stands = (c: Pick<Copy, 'at' | 'tried'> & { no?: Copy['no'] } | null | undefined): Pick<IntelSources['headlines'][number], 'state' | 'at'> => ({ state: !c ? 'not_asked' : c.no ?? (c.at === c.tried ? 'ok' : 'silent'), at: c?.at ?? null });
  return [...(setting.on ? [{ id: 'alpaca', name: 'Alpaca', ...stands(alpaca) }] : []), ...listed.map(({ id, name }) => ({ id, name, ...stands(outlets?.[id]) }))];
}
