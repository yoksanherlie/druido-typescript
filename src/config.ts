import { AuthenticationError, InvalidArgumentError } from './errors.js'
import type { RoutingOptions } from './types.js'

/** Default API address when neither `baseUrl` nor `DRUIDO_BASE_URL` is set. */
export const DEFAULT_BASE_URL = 'http://127.0.0.1:8080'
/** Default HTTP timeout in seconds. */
export const DEFAULT_REQUEST_TIMEOUT = 60
/** Default sandbox creation HTTP timeout in seconds (5 minutes). */
export const DEFAULT_CREATE_TIMEOUT = 300
/** Default retry count for idempotent GET network failures. */
export const DEFAULT_RETRIES = 2

/** Options for `new Druido(...)`. */
export interface DruidoOptions {
  /** Druido API key (`drd_...`). Defaults to `process.env.DRUIDO_API_KEY`. */
  apiKey?: string
  /** Druido API base URL. Defaults to `process.env.DRUIDO_BASE_URL ?? 'http://127.0.0.1:8080'`. */
  baseUrl?: string
  /** Default per-request HTTP timeout in **seconds**; `0` disables it. Default `60`. */
  requestTimeout?: number
  /** Default HTTP timeout in **seconds** for `sandboxes.create()`; `0` disables it. Default `300`. */
  createTimeout?: number
  /** Retry count for idempotent `GET` network failures. Default `2`. */
  retries?: number
  /** Extra HTTP headers sent with every request. */
  headers?: Record<string, string>
  /** Default routing options applied to `sandboxes.create()` when not overridden per call. */
  defaultRouting?: RoutingOptions
  /** Default `workloadType` applied to `sandboxes.create()` when not overridden per call. */
  defaultWorkloadType?: string
  /** Custom `fetch` implementation; defaults to `globalThis.fetch`. */
  fetch?: typeof fetch
}

/** Per-call transport options accepted by every SDK method. */
export interface RequestOptions {
  /** Per-call HTTP timeout override in **seconds**; `0` disables it. */
  requestTimeout?: number
  /** Cancels the in-flight call. Rejects with the signal's reason (`AbortError` by default). */
  signal?: AbortSignal
}

export interface ResolvedConfig {
  apiKey: string
  baseUrl: string
  requestTimeoutS: number
  createTimeoutS: number
  retries: number
  headers: Record<string, string>
  defaultRouting?: RoutingOptions
  defaultWorkloadType?: string
  fetch: typeof fetch
}

function env(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  const v = proc?.env?.[name]
  return v === '' ? undefined : v
}

export function validateNonNegativeSeconds(value: number, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new InvalidArgumentError(`${name} must be a non-negative number of seconds`, {
      code: 'invalid_argument',
    })
  }
  return value
}

export function resolveConfig(opts: DruidoOptions = {}): ResolvedConfig {
  const apiKey = opts.apiKey || env('DRUIDO_API_KEY')
  if (!apiKey) {
    throw new AuthenticationError(
      'Druido API key is required: set the DRUIDO_API_KEY environment variable or pass `apiKey`, ' +
        "e.g. new Druido({ apiKey: 'drd_...' })",
      { code: 'unauthorized' },
    )
  }
  const baseUrl = (opts.baseUrl || env('DRUIDO_BASE_URL') || DEFAULT_BASE_URL).replace(/\/+$/, '')
  const requestTimeoutS = validateNonNegativeSeconds(opts.requestTimeout ?? DEFAULT_REQUEST_TIMEOUT, 'requestTimeout')
  const createTimeoutS = validateNonNegativeSeconds(opts.createTimeout ?? DEFAULT_CREATE_TIMEOUT, 'createTimeout')
  const retries = opts.retries ?? DEFAULT_RETRIES
  if (!Number.isInteger(retries) || retries < 0) {
    throw new InvalidArgumentError('retries must be a non-negative integer', { code: 'invalid_argument' })
  }
  const f = opts.fetch ?? globalThis.fetch
  if (typeof f !== 'function') {
    throw new Error('@druido/sdk needs a global fetch (Node 18+) or a `fetch` option')
  }
  return {
    apiKey,
    baseUrl,
    requestTimeoutS,
    createTimeoutS,
    retries,
    headers: { ...opts.headers },
    defaultRouting: opts.defaultRouting ? { ...opts.defaultRouting } : undefined,
    defaultWorkloadType: opts.defaultWorkloadType,
    fetch: opts.fetch ?? f.bind(globalThis),
  }
}
