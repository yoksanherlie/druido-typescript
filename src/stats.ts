import type { ApiStatsReport } from './api.js'
import type { RequestOptions } from './config.js'
import type { HttpClient } from './http.js'
import { formatRfc3339, toStatsReport } from './parse.js'
import type { GroupByDimension, StatsReport } from './types.js'

/** Options for `client.stats.get()`. */
export interface GetStatsOptions extends RequestOptions {
  /** Start of the window (inclusive). Default: 24 hours ago. */
  since?: Date | string
  /** End of the window (exclusive). Default: now. */
  until?: Date | string
  /**
   * Grouping dimensions (`provider`, `region`, `workload_type`, `label`).
   * Pass an empty array `[]` for a single overall group (`group_by=`).
   */
  groupBy?: readonly GroupByDimension[]
}

/** Analytics resource (`client.stats`). */
export class Stats {
  /** @internal */
  constructor(private readonly http: HttpClient) {}

  async get(opts: GetStatsOptions = {}): Promise<StatsReport> {
    const query: Record<string, string | undefined> = {}
    if (opts.since !== undefined) query.since = formatRfc3339(opts.since)
    if (opts.until !== undefined) query.until = formatRfc3339(opts.until)
    if (opts.groupBy !== undefined) query.group_by = opts.groupBy.join(',')

    const raw = await this.http.json<ApiStatsReport>({
      method: 'GET',
      path: '/v1/stats',
      query,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return toStatsReport(raw)
  }
}
