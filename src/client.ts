import type { ApiHealthResponse } from './api.js'
import { type DruidoOptions, type RequestOptions, resolveConfig } from './config.js'
import { HttpClient } from './http.js'
import { Providers } from './providers.js'
import { Sandboxes } from './sandboxes.js'
import { Stats } from './stats.js'
import type { HealthStatus } from './types.js'
import { Volumes } from './volumes.js'

/**
 * Client for the Druido sandbox control plane.
 *
 * @example
 * ```ts
 * import { Druido } from '@druido/sdk'
 *
 * const client = new Druido()
 * const sb = await client.sandboxes.create({ timeout: 120 })
 * const res = await sb.exec('echo hello')
 * await sb.delete()
 * ```
 */
export class Druido {
  /** Sandbox lifecycle resource (`create`, `connect`, `get`, `list`, `setTimeout`, `delete`). */
  readonly sandboxes: Sandboxes
  /** Durable volume resource (`create`, `list`, `get`, `delete`, `sync`, checkpoints, files). */
  readonly volumes: Volumes
  /** Configured providers with health, capabilities, breaker state, and rolling stats. */
  readonly providers: Providers
  /** Operation latency, cost, cold/warm, and routing strategy analytics. */
  readonly stats: Stats

  private readonly http: HttpClient

  constructor(opts: DruidoOptions = {}) {
    const config = resolveConfig(opts)
    this.http = new HttpClient(config)
    this.sandboxes = new Sandboxes(this.http)
    this.volumes = new Volumes(this.http)
    this.providers = new Providers(this.http)
    this.stats = new Stats(this.http)
  }

  /** Liveness check (`GET /healthz`). */
  async health(opts: RequestOptions = {}): Promise<HealthStatus> {
    const raw = await this.http.json<ApiHealthResponse>({
      method: 'GET',
      path: '/healthz',
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
      includeAuth: false,
    })
    return { status: raw.status }
  }
}
