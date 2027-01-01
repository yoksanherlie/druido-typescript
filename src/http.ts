import type { ApiErrorBody } from './api.js'
import { type ResolvedConfig, validateNonNegativeSeconds } from './config.js'
import { APIConnectionError, DruidoError, DruidoTimeoutError, errorFromEnvelope } from './errors.js'

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

export interface RequestSpec {
  method: HttpMethod
  path: string
  query?: Record<string, string | number | undefined>
  json?: unknown
  /** Raw binary body, sent as application/octet-stream. */
  bytes?: Uint8Array
  accept?: string
  /** Deadline in **seconds**; `0` disables it, `undefined` uses configured requestTimeoutS. */
  timeoutS?: number
  signal?: AbortSignal
  /** Retry on transport-level network errors (idempotent GET reads only). */
  retry?: boolean
  /** Include Bearer authorization header (default true; false for `/healthz`). */
  includeAuth?: boolean
}

export interface OpenResponse {
  response: Response
  requestId?: string
  translate(err: unknown): unknown
  stopTimer(): void
  close(): void
}

const REQUEST_ID_HEADER = 'x-request-id'

class CallContext {
  readonly controller = new AbortController()
  timedOut = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly onAbort: () => void

  constructor(
    readonly timeoutS: number,
    readonly userSignal: AbortSignal | undefined,
  ) {
    this.onAbort = () => this.controller.abort(userSignal?.reason)
    if (userSignal) {
      if (userSignal.aborted) this.controller.abort(userSignal.reason)
      else userSignal.addEventListener('abort', this.onAbort, { once: true })
    }
    if (timeoutS > 0 && Number.isFinite(timeoutS)) {
      const ms = Math.ceil(timeoutS * 1000)
      this.timer = setTimeout(() => {
        this.timedOut = true
        this.controller.abort(
          new DruidoTimeoutError(`request timed out after ${timeoutS}s`, { code: 'request_timeout' }),
        )
      }, ms)
    }
  }

  get signal(): AbortSignal {
    return this.controller.signal
  }

  get aborted(): boolean {
    return this.controller.signal.aborted
  }

  translate(err: unknown): unknown {
    if (err instanceof DruidoError) return err
    if (this.timedOut) {
      return new DruidoTimeoutError(`request timed out after ${this.timeoutS}s`, {
        code: 'request_timeout',
        cause: err,
      })
    }
    if (this.userSignal?.aborted) return this.userSignal.reason ?? abortError()
    return new APIConnectionError(`network error: ${errMessage(err)}`, { code: 'network_error', cause: err })
  }

  stopTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
  }

  close(): void {
    this.stopTimer()
    this.userSignal?.removeEventListener('abort', this.onAbort)
  }
}

function abortError(): Error {
  return new DOMException('This operation was aborted', 'AbortError')
}

function errMessage(err: unknown): string {
  if (err instanceof Error) {
    const cause = (err as { cause?: unknown }).cause
    if (cause instanceof Error && cause.message) return `${err.message} (${cause.message})`
    return err.message
  }
  return String(err)
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(done, ms)
    function done() {
      clearTimeout(t)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
  })
}

/** Zero-dependency `fetch` transport: auth, deadlines, abort, retries, and error mapping. */
export class HttpClient {
  constructor(readonly config: ResolvedConfig) {}

  private url(path: string, query?: RequestSpec['query']): string {
    let u = this.config.baseUrl + path
    if (query) {
      const qs = new URLSearchParams()
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined) qs.set(k, String(v))
      }
      const s = qs.toString()
      if (s) u += `?${s}`
    }
    return u
  }

  async open(spec: RequestSpec): Promise<OpenResponse> {
    const timeoutS =
      spec.timeoutS === undefined
        ? this.config.requestTimeoutS
        : validateNonNegativeSeconds(spec.timeoutS, 'requestTimeout')
    const ctx = new CallContext(timeoutS, spec.signal)
    const headers: Record<string, string> = {
      ...this.config.headers,
      Accept: spec.accept ?? 'application/json',
    }
    if (spec.includeAuth !== false) {
      headers.Authorization = `Bearer ${this.config.apiKey}`
    }
    let body: BodyInit | undefined
    if (spec.json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(spec.json)
    } else if (spec.bytes !== undefined) {
      headers['Content-Type'] = 'application/octet-stream'
      body = spec.bytes as BodyInit
    }
    const url = this.url(spec.path, spec.query)
    const maxRetries = spec.retry ? Math.max(0, this.config.retries) : 0

    try {
      let response: Response
      for (let attempt = 0; ; attempt++) {
        try {
          response = await this.config.fetch(url, { method: spec.method, headers, body, signal: ctx.signal })
          break
        } catch (err) {
          if (ctx.aborted || attempt >= maxRetries) throw err
          await sleep(Math.min(200 * 2 ** attempt, 2_000) * (0.5 + Math.random() / 2), ctx.signal)
          if (ctx.aborted) throw err
        }
      }
      if (!response.ok) throw await this.errorFrom(response)
      return {
        response,
        requestId: response.headers.get(REQUEST_ID_HEADER) ?? undefined,
        translate: (e) => ctx.translate(e),
        stopTimer: () => ctx.stopTimer(),
        close: () => ctx.close(),
      }
    } catch (err) {
      ctx.close()
      throw ctx.translate(err)
    }
  }

  async json<T>(spec: RequestSpec): Promise<T> {
    const r = await this.open(spec)
    try {
      const text = await r.response.text()
      return (text ? JSON.parse(text) : undefined) as T
    } catch (err) {
      throw r.translate(err)
    } finally {
      r.close()
    }
  }

  async bytes(spec: RequestSpec): Promise<Uint8Array> {
    const r = await this.open(spec)
    try {
      return new Uint8Array(await r.response.arrayBuffer())
    } catch (err) {
      throw r.translate(err)
    } finally {
      r.close()
    }
  }

  async empty(spec: RequestSpec): Promise<void> {
    const r = await this.open(spec)
    try {
      await r.response.body?.cancel()
    } catch {
      // ignore: status already succeeded
    } finally {
      r.close()
    }
  }

  private async errorFrom(response: Response): Promise<DruidoError> {
    const requestId = response.headers.get(REQUEST_ID_HEADER) ?? undefined
    let text = ''
    try {
      text = await response.text()
    } catch {
      // body unreadable; fall back to status
    }
    let body: ApiErrorBody | undefined
    try {
      const parsed = JSON.parse(text) as unknown
      if (parsed && typeof parsed === 'object' && 'error' in parsed) body = parsed as ApiErrorBody
    } catch {
      // not JSON
    }
    return errorFromEnvelope(body, {
      statusCode: response.status,
      requestId,
      fallbackMessage: text.trim().slice(0, 500) || `${response.status} ${response.statusText}`.trim(),
    })
  }
}
