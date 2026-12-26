import type {
  ApiCreateSandboxRequest,
  ApiCreateSandboxResponse,
  ApiListSandboxesResponse,
  ApiSandbox,
  ApiSetTimeoutRequest,
} from './api.js'
import type { RequestOptions } from './config.js'
import { DruidoError, InvalidArgumentError, SandboxNotFoundError } from './errors.js'
import type { HttpClient } from './http.js'
import {
  secondsToTimeoutS,
  toMountRequests,
  toPortabilityWire,
  toRoutingInfo,
  toSandboxInfo,
  validateEgress,
  validateLimit,
  validateRouting,
} from './parse.js'
import { type DeleteSandboxOptions, Sandbox } from './sandbox.js'
import type {
  MountRequest,
  NetworkOptions,
  PortabilityPolicy,
  RoutingOptions,
  SandboxInfo,
  SandboxState,
} from './types.js'

/** Options for `client.sandboxes.create()`. */
export interface CreateSandboxOptions extends RequestOptions {
  /** Template alias (e.g. `base`) or raw provider template / image name. */
  template?: string
  /** vCPUs (>= 1). */
  cpu?: number
  /** Memory in MB (>= 128). */
  memoryMb?: number
  /** Sandbox lifetime in **seconds** (rounded up to whole seconds). */
  timeout?: number
  /** Environment variables for every command in the sandbox. */
  env?: Record<string, string>
  /** Free-form metadata labels returned with the sandbox. */
  metadata?: Record<string, string>
  /** Label used to group stats (default `default`). */
  workloadType?: string
  /** Provider routing preferences (overrides client `defaultRouting` if given). */
  routing?: RoutingOptions
  /** Outbound network policy (`egress: 'allow' | 'none'`). */
  network?: NetworkOptions
  /** Durable volumes to attach at sandbox creation. */
  mounts?: MountRequest[]
  /** Failover, flush-barrier, and pre-exec checkpoint policy. */
  portability?: PortabilityPolicy
}

/** Options for `client.sandboxes.connect()`. */
export interface ConnectSandboxOptions extends RequestOptions {
  /** New lifetime in **seconds** from now; applied only if longer than remaining lifetime. */
  timeout?: number
}

/** Options for `client.sandboxes.list()`. */
export interface ListSandboxesOptions extends RequestOptions {
  state?: SandboxState
  provider?: string
  /** Maximum number of sandboxes to return (1 to 1000, default 100). */
  limit?: number
}

function sandboxPath(id: string): string {
  return `/v1/sandboxes/${encodeURIComponent(id)}`
}

/** Sandbox lifecycle resource (`client.sandboxes`). */
export class Sandboxes {
  /** @internal */
  constructor(private readonly http: HttpClient) {}

  /** Creates a sandbox and returns a live {@link Sandbox} handle. Never retried. */
  async create(opts: CreateSandboxOptions = {}): Promise<Sandbox> {
    const body: ApiCreateSandboxRequest = {}
    if (opts.template !== undefined) body.template = opts.template
    if (opts.cpu !== undefined) {
      if (!Number.isInteger(opts.cpu) || opts.cpu < 1) {
        throw new InvalidArgumentError('cpu must be an integer >= 1', { code: 'invalid_argument' })
      }
      body.cpu = opts.cpu
    }
    if (opts.memoryMb !== undefined) {
      if (!Number.isInteger(opts.memoryMb) || opts.memoryMb < 128) {
        throw new InvalidArgumentError('memoryMb must be an integer >= 128', { code: 'invalid_argument' })
      }
      body.memory_mb = opts.memoryMb
    }
    if (opts.timeout !== undefined) body.timeout_s = secondsToTimeoutS(opts.timeout, 'timeout')
    if (opts.env && Object.keys(opts.env).length > 0) body.env = { ...opts.env }
    if (opts.metadata && Object.keys(opts.metadata).length > 0) body.metadata = { ...opts.metadata }

    const workloadType = opts.workloadType ?? this.http.config.defaultWorkloadType
    if (workloadType !== undefined) body.workload_type = workloadType

    const routing = validateRouting(opts.routing ?? this.http.config.defaultRouting)
    if (routing) {
      const r: NonNullable<ApiCreateSandboxRequest['routing']> = {}
      if (routing.strategy !== undefined) r.strategy = routing.strategy
      if (routing.providers?.length) r.providers = [...routing.providers]
      if (routing.region !== undefined) r.region = routing.region
      if (routing.sizeFit !== undefined) r.size_fit = routing.sizeFit
      if (Object.keys(r).length > 0) body.routing = r
    }

    let requestedEgress: 'allow' | 'none' | undefined
    if (opts.network !== undefined) {
      const extraKeys = Object.keys(opts.network).filter((k) => k !== 'egress')
      if (extraKeys.length > 0) {
        throw new InvalidArgumentError(`unknown network option(s): ${extraKeys.join(', ')}`, {
          code: 'invalid_argument',
        })
      }
      requestedEgress = validateEgress(opts.network.egress)
      if (requestedEgress !== undefined) body.network = { egress: requestedEgress }
    }

    if (opts.mounts && opts.mounts.length > 0) {
      body.mounts = toMountRequests(opts.mounts)
    }
    if (opts.portability !== undefined) {
      body.portability = toPortabilityWire(opts.portability)
    }

    const res = await this.http.json<ApiCreateSandboxResponse>({
      method: 'POST',
      path: '/v1/sandboxes',
      json: body,
      timeoutS: opts.requestTimeout ?? this.http.config.createTimeoutS,
      signal: opts.signal,
      retry: false,
    })

    if (requestedEgress === 'none' && res.network?.egress !== 'none') {
      // Fail closed: destroy the sandbox if an older server ignored network.egress="none".
      await this.delete(res.id, { missingOk: true }).catch(() => false)
      throw new DruidoError(
        `server ignored network.egress "none" (sandbox ${res.id} reports ${JSON.stringify(res.network?.egress ?? null)}); ` +
          'the sandbox was deleted. Upgrade the Druido server.',
        { code: 'unsupported' },
      )
    }

    return new Sandbox({
      id: res.id,
      provider: res.provider,
      region: res.region || undefined,
      computeGeneration: res.compute_generation,
      routing: toRoutingInfo(res.routing, res),
      http: this.http,
    })
  }

  /** Attaches to an existing non-ended sandbox by ID. */
  async connect(sandboxId: string, opts: ConnectSandboxOptions = {}): Promise<Sandbox> {
    const info = await this.get(sandboxId, opts)
    if (info.state === 'ended') {
      throw new SandboxNotFoundError(`sandbox ${sandboxId} has ended`, { code: 'sandbox_not_found' })
    }
    if (opts.timeout !== undefined) {
      const requestedS = secondsToTimeoutS(opts.timeout, 'timeout')
      const remainingS = (info.expiresAt.getTime() - Date.now()) / 1000
      if (requestedS > remainingS) {
        await this.setTimeout(sandboxId, requestedS, opts)
      }
    }
    return new Sandbox({
      id: info.id,
      provider: info.provider,
      region: info.region,
      computeGeneration: info.computeGeneration,
      http: this.http,
    })
  }

  /** Gets metadata for any sandbox (including ended ones to inspect cost/endReason). */
  async get(sandboxId: string, opts: RequestOptions = {}): Promise<SandboxInfo> {
    const raw = await this.http.json<ApiSandbox>({
      method: 'GET',
      path: sandboxPath(sandboxId),
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return toSandboxInfo(raw)
  }

  /** Lists sandboxes owned by this API key, newest first. */
  async list(opts: ListSandboxesOptions = {}): Promise<SandboxInfo[]> {
    const limit = validateLimit(opts.limit)
    const raw = await this.http.json<ApiListSandboxesResponse>({
      method: 'GET',
      path: '/v1/sandboxes',
      query: {
        state: opts.state,
        provider: opts.provider,
        limit,
      },
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return (raw.sandboxes ?? []).map(toSandboxInfo)
  }

  /** Resets a sandbox's remaining lifetime to `timeout` seconds from now. */
  async setTimeout(sandboxId: string, timeout: number, opts: RequestOptions = {}): Promise<SandboxInfo> {
    const body: ApiSetTimeoutRequest = { timeout_s: secondsToTimeoutS(timeout, 'timeout') }
    const raw = await this.http.json<ApiSandbox>({
      method: 'POST',
      path: `${sandboxPath(sandboxId)}/timeout`,
      json: body,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: false,
    })
    return toSandboxInfo(raw)
  }

  /** Destroys a sandbox by ID. Set `missingOk: true` to return `false` on 404. */
  async delete(sandboxId: string, opts: DeleteSandboxOptions = {}): Promise<boolean> {
    const missingOk = opts.missingOk ?? false
    try {
      await this.http.empty({
        method: 'DELETE',
        path: sandboxPath(sandboxId),
        timeoutS: opts.requestTimeout,
        signal: opts.signal,
        retry: false,
      })
      return true
    } catch (err) {
      if (missingOk && err instanceof SandboxNotFoundError && err.statusCode === 404) return false
      throw err
    }
  }
}
