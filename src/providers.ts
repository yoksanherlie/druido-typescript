import type { ApiListProvidersResponse } from './api.js'
import type { RequestOptions } from './config.js'
import type { HttpClient } from './http.js'
import { toProvidersResponse, validateWindowS } from './parse.js'
import type { ProvidersResponse } from './types.js'

/** Options for `client.providers.list()`. */
export interface ListProvidersOptions extends RequestOptions {
  /** Rolling stats window in **seconds** (1 to 31,622,400; default 3600). */
  window?: number
}

/** Provider health, capabilities, breaker state, and rolling stats (`client.providers`). */
export class Providers {
  /** @internal */
  constructor(private readonly http: HttpClient) {}

  async list(opts: ListProvidersOptions = {}): Promise<ProvidersResponse> {
    const windowS = opts.window !== undefined ? validateWindowS(opts.window, 'window') : undefined
    const raw = await this.http.json<ApiListProvidersResponse>({
      method: 'GET',
      path: '/v1/providers',
      query: windowS !== undefined ? { window_s: windowS } : undefined,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return toProvidersResponse(raw)
  }
}
