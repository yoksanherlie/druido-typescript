import type {
  ApiErrorBody,
  ApiExecExitEvent,
  ApiExecMigratedEvent,
  ApiExecOutputEvent,
  ApiExecRequest,
  ApiExecResult,
  ApiExecRetryEvent,
  ApiMigrateSandboxRequest,
  ApiMigrateSandboxResponse,
  ApiRecoverSandboxRequest,
  ApiRecoverSandboxResponse,
  ApiSandbox,
  ApiSetTimeoutRequest,
} from './api.js'
import type { RequestOptions } from './config.js'
import {
  CommandExitError,
  errorFromEnvelope,
  InvalidArgumentError,
  SandboxNotFoundError,
  StreamError,
} from './errors.js'
import { SandboxFiles } from './files.js'
import type { HttpClient } from './http.js'
import {
  secondsToExecTimeoutMs,
  secondsToTimeoutS,
  toExecResult,
  toMigrateSandboxResult,
  toRecoverSandboxResult,
  toSandboxInfo,
  validateShell,
  validateStrategy,
} from './parse.js'
import { readSSE } from './sse.js'
import {
  type CommandShell,
  DEFAULT_COMMAND_SHELL,
  DEFAULT_COMMAND_TIMEOUT,
  type ExecMigratedEvent,
  type ExecResult,
  type ExecRetryEvent,
  type MigrateSandboxResult,
  type RecoverSandboxResult,
  type RoutingInfo,
  type RoutingStrategy,
  type SandboxInfo,
} from './types.js'

/** Options for `sb.exec()`. */
export interface ExecOptions extends RequestOptions {
  /** Shell to run the command with. Default `'auto'` (login bash if present, else sh). */
  shell?: CommandShell
  /** Extra environment variables for this command only. */
  env?: Record<string, string>
  /** Working directory for this command. */
  cwd?: string
  /**
   * Command timeout in **seconds**. Default `60`. `0` means no limit (sent as 24 hours).
   * Fractional seconds are supported (e.g. `1.5`).
   */
  timeout?: number
  /** Optional label for grouping this command in `GET /v1/stats?group_by=label`. */
  label?: string
  /** Allow rollback to the pre-exec checkpoint and transparent replay if compute dies mid-exec. */
  idempotent?: boolean
  /** Streaming stdout chunk callback. Providing any SSE callback switches to SSE streaming. */
  onStdout?: (data: string) => unknown
  /** Streaming stderr chunk callback. Providing any SSE callback switches to SSE streaming. */
  onStderr?: (data: string) => unknown
  /** Called when idle-loss failover succeeds before exec starts. */
  onMigrated?: (event: ExecMigratedEvent) => unknown
  /** Called before replaying an idempotent exec on replacement compute. */
  onRetry?: (event: ExecRetryEvent) => unknown
  /**
   * If `true`, throw {@link CommandExitError} when `exitCode !== 0`.
   * Default `false`: returns {@link ExecResult} directly for any exit code.
   */
  check?: boolean
}

/** Options for `sb.migrate()`. */
export interface MigrateSandboxOptions extends RequestOptions {
  providers?: string[]
  region?: string
  strategy?: RoutingStrategy
  /** Exclude the current provider when selecting migration targets (server default `true`). */
  excludeCurrent?: boolean
  /** Force migration even if an exec is in flight (server default `false`). */
  force?: boolean
}

/** Options for `sb.recover()`. */
export interface RecoverSandboxOptions extends RequestOptions {
  providers?: string[]
  region?: string
  strategy?: RoutingStrategy
  /** New sandbox lifetime in **seconds** (rounded up to whole seconds). */
  timeout?: number
  /** Named checkpoint to restore on writable mounts during recovery. */
  restoreCheckpoint?: string
}

/** Options for `sb.delete()`. */
export interface DeleteSandboxOptions extends RequestOptions {
  /** If `true`, return `false` on 404 instead of throwing {@link SandboxNotFoundError}. */
  missingOk?: boolean
}

export interface SandboxInit {
  id: string
  provider: string
  region?: string
  computeGeneration?: number
  routing?: RoutingInfo
  http: HttpClient
}

const ASYNC_DISPOSE: typeof Symbol.asyncDispose = (Symbol.asyncDispose ??
  Symbol.for('Symbol.asyncDispose')) as typeof Symbol.asyncDispose

/**
 * Live handle to a Druido sandbox.
 *
 * Supports `await using sb = await client.sandboxes.create()` (ES explicit resource
 * management) to automatically delete the sandbox on scope exit.
 */
export class Sandbox {
  readonly id: string
  readonly routing?: RoutingInfo
  readonly files: SandboxFiles

  private _provider: string
  private _region?: string
  private _computeGeneration?: number
  private readonly http: HttpClient

  /** @internal */
  constructor(init: SandboxInit) {
    this.id = init.id
    this._provider = init.provider
    if (init.region) this._region = init.region
    if (init.computeGeneration !== undefined) this._computeGeneration = init.computeGeneration
    if (init.routing) this.routing = init.routing
    this.http = init.http
    this.files = new SandboxFiles(init.id, init.http)
  }

  get provider(): string {
    return this._provider
  }

  get region(): string | undefined {
    return this._region
  }

  get computeGeneration(): number | undefined {
    return this._computeGeneration
  }

  private endpoint(): string {
    return `/v1/sandboxes/${encodeURIComponent(this.id)}`
  }

  private syncIncarnation(provider?: string, region?: string, computeGeneration?: number): void {
    if (provider) this._provider = provider
    if (region !== undefined) this._region = region || undefined
    if (computeGeneration !== undefined) this._computeGeneration = computeGeneration
  }

  /**
   * Runs `cmd` inside the sandbox and returns an {@link ExecResult}.
   *
   * By default (`check: false`), non-zero exit codes return normally in
   * `result.exitCode`. Pass `check: true` to throw {@link CommandExitError}.
   */
  async exec(cmd: string, opts: ExecOptions = {}): Promise<ExecResult> {
    if (typeof cmd !== 'string' || cmd.trim() === '') {
      throw new InvalidArgumentError('cmd must be a non-empty string', { code: 'invalid_argument' })
    }
    const shell = validateShell(opts.shell ?? DEFAULT_COMMAND_SHELL)
    const timeoutS = opts.timeout ?? DEFAULT_COMMAND_TIMEOUT
    const commandMs = secondsToExecTimeoutMs(timeoutS, 'timeout')

    const body: ApiExecRequest = { cmd, shell, timeout_ms: commandMs }
    if (opts.env && Object.keys(opts.env).length > 0) body.env = { ...opts.env }
    if (opts.cwd !== undefined) body.cwd = opts.cwd
    if (opts.label !== undefined) body.label = opts.label
    if (opts.idempotent !== undefined) body.idempotent = opts.idempotent

    const baseReqS = opts.requestTimeout ?? this.http.config.requestTimeoutS
    const deadlineS = baseReqS === 0 || timeoutS === 0 ? 0 : commandMs / 1000 + baseReqS

    const streaming = Boolean(opts.onStdout || opts.onStderr || opts.onMigrated || opts.onRetry)
    const { result, requestId } = streaming
      ? await this.execStreaming(body, deadlineS, opts)
      : await this.execBuffered(body, deadlineS, opts)

    this.syncIncarnation(result.provider, undefined, result.computeGeneration)
    if (opts.check && result.exitCode !== 0) {
      throw new CommandExitError(result, { requestId })
    }
    return result
  }

  private async execBuffered(
    body: ApiExecRequest,
    deadlineS: number,
    opts: ExecOptions,
  ): Promise<{ result: ExecResult; requestId?: string }> {
    const r = await this.http.open({
      method: 'POST',
      path: `${this.endpoint()}/exec`,
      json: body,
      timeoutS: deadlineS,
      signal: opts.signal,
      retry: false,
    })
    try {
      return { result: toExecResult((await r.response.json()) as ApiExecResult), requestId: r.requestId }
    } catch (err) {
      throw r.translate(err)
    } finally {
      r.close()
    }
  }

  private async execStreaming(
    body: ApiExecRequest,
    deadlineS: number,
    opts: ExecOptions,
  ): Promise<{ result: ExecResult; requestId?: string }> {
    const r = await this.http.open({
      method: 'POST',
      path: `${this.endpoint()}/exec`,
      json: body,
      accept: 'text/event-stream',
      timeoutS: deadlineS,
      signal: opts.signal,
      retry: false,
    })
    const { requestId } = r
    try {
      const contentType = r.response.headers.get('content-type') ?? ''
      if (!contentType.includes('text/event-stream')) {
        const res = toExecResult((await r.response.json()) as ApiExecResult)
        if (res.stdout) await invokeCallback(opts.onStdout, res.stdout)
        if (res.stderr) await invokeCallback(opts.onStderr, res.stderr)
        return { result: res, requestId }
      }
      if (!r.response.body) throw new StreamError('empty response body', { code: 'stream_error', requestId })

      let stdout = ''
      let stderr = ''
      for await (const ev of readSSE(r.response.body)) {
        switch (ev.event) {
          case 'stdout': {
            const { data } = parseOutputEvent(ev.data, requestId)
            stdout += data
            await invokeCallback(opts.onStdout, data)
            break
          }
          case 'stderr': {
            const { data } = parseOutputEvent(ev.data, requestId)
            stderr += data
            await invokeCallback(opts.onStderr, data)
            break
          }
          case 'migrated': {
            const raw = parseMigratedEvent(ev.data, requestId)
            this.syncIncarnation(raw.provider, undefined, raw.compute_generation)
            await invokeCallback(opts.onMigrated, {
              previousProvider: raw.previous_provider,
              provider: raw.provider,
              computeGeneration: raw.compute_generation,
            })
            break
          }
          case 'retry': {
            const raw = parseRetryEvent(ev.data, requestId)
            // Server resets output buffer before replaying an idempotent exec.
            stdout = ''
            stderr = ''
            this.syncIncarnation(raw.provider, undefined, raw.compute_generation)
            await invokeCallback(opts.onRetry, {
              reason: raw.reason,
              previousProvider: raw.previous_provider,
              provider: raw.provider,
              computeGeneration: raw.compute_generation,
              checkpointRestored: raw.checkpoint_restored,
            })
            break
          }
          case 'exit': {
            const exit = parseExitEvent(ev.data, requestId)
            return {
              result: toExecResult({
                stdout,
                stderr,
                exit_code: exit.exit_code,
                duration_ms: exit.duration_ms,
                provider: exit.provider,
                compute_generation: exit.compute_generation,
                recovered: exit.recovered,
              }),
              requestId,
            }
          }
          case 'error':
            throw errorFromEnvelope(parseErrorEvent(ev.data, requestId), { requestId })
        }
      }
      throw new StreamError('stream ended before the command finished', { code: 'stream_error', requestId })
    } catch (err) {
      if (err instanceof CallbackFailure) throw err.inner
      throw r.translate(err)
    } finally {
      r.close()
    }
  }

  /** Live-migrates this portable sandbox to another eligible provider. Never retried. */
  async migrate(opts: MigrateSandboxOptions = {}): Promise<MigrateSandboxResult> {
    const body: Partial<ApiMigrateSandboxRequest> = {}
    if (opts.providers?.length) body.providers = [...opts.providers]
    if (opts.region !== undefined) body.region = opts.region
    const strategy = validateStrategy(opts.strategy)
    if (strategy !== undefined) body.strategy = strategy
    if (opts.excludeCurrent !== undefined) body.exclude_current = opts.excludeCurrent
    if (opts.force !== undefined) body.force = opts.force

    const raw = await this.http.json<ApiMigrateSandboxResponse>({
      method: 'POST',
      path: `${this.endpoint()}/migrate`,
      json: body,
      timeoutS: opts.requestTimeout ?? this.http.config.createTimeoutS,
      signal: opts.signal,
      retry: false,
    })
    const result = toMigrateSandboxResult(raw)
    this.syncIncarnation(result.sandbox.provider, result.sandbox.region ?? '', result.computeGeneration)
    return result
  }

  /** Recovers a stopped or lost portable sandbox onto fresh compute. Never retried. */
  async recover(opts: RecoverSandboxOptions = {}): Promise<RecoverSandboxResult> {
    const body: ApiRecoverSandboxRequest = {}
    if (opts.providers?.length) body.providers = [...opts.providers]
    if (opts.region !== undefined) body.region = opts.region
    const strategy = validateStrategy(opts.strategy)
    if (strategy !== undefined) body.strategy = strategy
    if (opts.timeout !== undefined) body.timeout_s = secondsToTimeoutS(opts.timeout, 'timeout')
    if (opts.restoreCheckpoint !== undefined) body.restore_checkpoint = opts.restoreCheckpoint

    const raw = await this.http.json<ApiRecoverSandboxResponse>({
      method: 'POST',
      path: `${this.endpoint()}/recover`,
      json: body,
      timeoutS: opts.requestTimeout ?? this.http.config.createTimeoutS,
      signal: opts.signal,
      retry: false,
    })
    const result = toRecoverSandboxResult(raw)
    this.syncIncarnation(result.sandbox.provider, result.sandbox.region ?? '', result.sandbox.computeGeneration)
    return result
  }

  /** Fetches fresh sandbox state and metadata from the server. */
  async getInfo(opts: RequestOptions = {}): Promise<SandboxInfo> {
    const raw = await this.http.json<ApiSandbox>({
      method: 'GET',
      path: this.endpoint(),
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return toSandboxInfo(raw)
  }

  /** Returns `true` while the sandbox is in the `running` state. */
  async isRunning(opts: RequestOptions = {}): Promise<boolean> {
    try {
      return (await this.getInfo(opts)).state === 'running'
    } catch (err) {
      if (err instanceof SandboxNotFoundError) return false
      throw err
    }
  }

  /** Resets the sandbox lifetime to `timeout` seconds from now (can shorten or extend). */
  async setTimeout(timeout: number, opts: RequestOptions = {}): Promise<SandboxInfo> {
    const body: ApiSetTimeoutRequest = { timeout_s: secondsToTimeoutS(timeout, 'timeout') }
    const raw = await this.http.json<ApiSandbox>({
      method: 'POST',
      path: `${this.endpoint()}/timeout`,
      json: body,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: false,
    })
    return toSandboxInfo(raw)
  }

  /** Destroys the sandbox. Defaults `missingOk: true` for convenient cleanup. */
  async delete(opts: DeleteSandboxOptions = {}): Promise<boolean> {
    const missingOk = opts.missingOk ?? true
    try {
      await this.http.empty({
        method: 'DELETE',
        path: this.endpoint(),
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

  /** Async explicit resource management (`await using sb = await client.sandboxes.create()`). */
  async [ASYNC_DISPOSE](): Promise<void> {
    await this.delete({ missingOk: true })
  }
}

class CallbackFailure {
  constructor(readonly inner: unknown) {}
}

async function invokeCallback<T>(fn: ((arg: T) => unknown) | undefined, arg: T): Promise<void> {
  if (!fn) return
  try {
    await fn(arg)
  } catch (err) {
    throw new CallbackFailure(err)
  }
}

function malformedEvent(kind: string, data: string, requestId: string | undefined, cause?: unknown): StreamError {
  return new StreamError(`malformed ${kind} from server: ${data.slice(0, 200)}`, {
    code: 'stream_error',
    requestId,
    cause,
  })
}

function parseJSONObject(data: string, requestId: string | undefined): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch (err) {
    throw malformedEvent('event', data, requestId, err)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw malformedEvent('event', data, requestId)
  }
  return parsed as Record<string, unknown>
}

function parseOutputEvent(data: string, requestId: string | undefined): ApiExecOutputEvent {
  const obj = parseJSONObject(data, requestId)
  if (typeof obj.data !== 'string') throw malformedEvent('output event', data, requestId)
  return { data: obj.data }
}

function parseMigratedEvent(data: string, requestId: string | undefined): ApiExecMigratedEvent {
  const obj = parseJSONObject(data, requestId)
  if (
    typeof obj.previous_provider !== 'string' ||
    typeof obj.provider !== 'string' ||
    typeof obj.compute_generation !== 'number'
  ) {
    throw malformedEvent('migrated event', data, requestId)
  }
  return {
    previous_provider: obj.previous_provider,
    provider: obj.provider,
    compute_generation: obj.compute_generation,
  }
}

function parseRetryEvent(data: string, requestId: string | undefined): ApiExecRetryEvent {
  const obj = parseJSONObject(data, requestId)
  if (
    typeof obj.reason !== 'string' ||
    typeof obj.previous_provider !== 'string' ||
    typeof obj.provider !== 'string' ||
    typeof obj.compute_generation !== 'number' ||
    typeof obj.checkpoint_restored !== 'boolean'
  ) {
    throw malformedEvent('retry event', data, requestId)
  }
  return {
    reason: obj.reason,
    previous_provider: obj.previous_provider,
    provider: obj.provider,
    compute_generation: obj.compute_generation,
    checkpoint_restored: obj.checkpoint_restored,
  }
}

function parseExitEvent(data: string, requestId: string | undefined): ApiExecExitEvent {
  const obj = parseJSONObject(data, requestId)
  if (typeof obj.exit_code !== 'number' || typeof obj.duration_ms !== 'number') {
    throw malformedEvent('exit event', data, requestId)
  }
  const out: ApiExecExitEvent = { exit_code: obj.exit_code, duration_ms: obj.duration_ms }
  if (typeof obj.provider === 'string') out.provider = obj.provider
  if (typeof obj.compute_generation === 'number') out.compute_generation = obj.compute_generation
  if (typeof obj.recovered === 'boolean') out.recovered = obj.recovered
  return out
}

function parseErrorEvent(data: string, requestId: string | undefined): ApiErrorBody {
  const obj = parseJSONObject(data, requestId)
  if (typeof obj.error !== 'object' || obj.error === null || Array.isArray(obj.error)) {
    throw malformedEvent('error event', data, requestId)
  }
  return obj as unknown as ApiErrorBody
}
