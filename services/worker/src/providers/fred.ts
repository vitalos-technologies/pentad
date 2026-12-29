// The days on which economic figures are due (DAT-042). FRED gives days only, no time.
import { BadRow, date, isObject, object, rowsOf } from './check.ts';
import type { ProviderClient } from './client.ts';
import type { Batch } from './types.ts';

/** More than a release has days ahead of it. */
const NEWEST = 200;

export class FredReleases {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  /** The days of one release from `start` to `end`. The newest come first, and those still to come are only given when asked for as days without data. */
  async days(releaseId: number, start: string, end: string): Promise<Batch<{ date: string }>> {
    const got = await this.#client.get('fred.release_dates', { release_id: String(releaseId), include_release_dates_with_no_data: 'true', sort_order: 'desc', limit: String(NEWEST) });
    if (!got.ok) return { rows: [], bad: 0, complete: false };
    if (!isObject(got.json) || !Array.isArray(got.json.release_dates)) return { rows: [], bad: 1, complete: false };
    const { rows, bad } = rowsOf(got.json.release_dates, item => {
      const r = object(item);
      if (r.release_id !== releaseId) throw new BadRow('another release');
      return date(r.date);
    });
    return { rows: [...new Set(rows)].filter(d => d >= start && d <= end).sort().map(d => ({ date: d, rawId: got.rawId, fetchedAt: got.fetchedAt })), bad, complete: true };
  }
}
