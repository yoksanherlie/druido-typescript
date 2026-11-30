import type {
  ApiErrorBody,
  ApiExecExitEvent,
  ApiExecOutputEvent,
  ApiExecRequest,
  ApiExecResult,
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
import { secondsToExecTimeoutMs, secondsToTimeoutS, toExecResult, toSandboxInfo, validateShell } from './parse.js'
import { readSSE } from './sse.js'
import {
  type CommandShell,
  DEFAULT_COMMAND_SHELL,
  DEFAULT_COMMAND_TIMEOUT,
  type ExecResult,
  type RoutingInfo,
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
  /** Streaming stdout chunk callback. Providing `onStdout` or `onStderr` switches to SSE streaming. */
  onStdout?: (data: string) => unknown
  /** Streaming stderr chunk callback. Providing `onStdout` or `onStderr` switches to SSE streaming. */
  onStderr?: (data: string) => unknown
  /**
   * If `true`, throw {@link CommandExitError} when `exitCode !== 0`.
   * Default `false`: returns {@link ExecResult} directly for any exit code.
   */
  check?: boolean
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
  readonly provider: string
  readonly region?: string
  readonly routing?: RoutingInfo
  readonly files: SandboxFiles

  private readonly http: HttpClient

  /** @internal */
  constructor(init: SandboxInit) {
    this.id = init.id
    this.provider = init.provider
    if (init.region) this.region = init.region
    if (init.routing) this.routing = init.routing
    this.http = init.http
    this.files = new SandboxFiles(init.id, init.http)
  }

  private endpoint(): string {
    return `/v1/sandboxes/${encodeURIComponent(this.id)}`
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

    const baseReqS = opts.requestTimeout ?? this.http.config.requestTimeoutS
    const deadlineS = baseReqS === 0 || timeoutS === 0 ? 0 : commandMs / 1000 + baseReqS

    const streaming = Boolean(opts.onStdout || opts.onStderr)
    const result = streaming
      ? await this.execStreaming(body, deadlineS, opts)
      : toExecResult(
          await this.http.json<ApiExecResult>({
            method: 'POST',
            path: `${this.endpoint()}/exec`,
            json: body,
            timeoutS: deadlineS,
            signal: opts.signal,
            retry: false,
          }),
        )

    if (opts.check && result.exitCode !== 0) {
      throw new CommandExitError(result)
    }
    return result
  }

  private async execStreaming(body: ApiExecRequest, deadlineS: number, opts: ExecOptions): Promise<ExecResult> {
    const r = await this.http.open({
      method: 'POST',
      path: `${this.endpoint()}/exec`,
      json: body,
      accept: 'text/event-stream',
      timeoutS: deadlineS,
      signal: opts.signal,
      retry: false,
    })
    const requestId = r.response.headers.get('x-request-id') ?? undefined
    try {
      const contentType = r.response.headers.get('content-type') ?? ''
      if (!contentType.includes('text/event-stream')) {
        const res = toExecResult((await r.response.json()) as ApiExecResult)
        if (res.stdout) await invokeCallback(opts.onStdout, res.stdout)
        if (res.stderr) await invokeCallback(opts.onStderr, res.stderr)
        return res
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
          case 'exit': {
            const exit = parseExitEvent(ev.data, requestId)
            return toExecResult({ stdout, stderr, exit_code: exit.exit_code, duration_ms: exit.duration_ms })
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

async function invokeCallback(fn: ((data: string) => unknown) | undefined, data: string): Promise<void> {
  if (!fn) return
  try {
    await fn(data)
  } catch (err) {
    throw new CallbackFailure(err)
  }
}

function parseJSONObject(data: string, requestId: string | undefined): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch (err) {
    throw new StreamError(`malformed event from server: ${data.slice(0, 200)}`, {
      code: 'stream_error',
      requestId,
      cause: err,
    })
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new StreamError(`malformed event from server: ${data.slice(0, 200)}`, { code: 'stream_error', requestId })
  }
  return parsed as Record<string, unknown>
}

function parseOutputEvent(data: string, requestId: string | undefined): ApiExecOutputEvent {
  const obj = parseJSONObject(data, requestId)
  if (typeof obj.data !== 'string') {
    throw new StreamError(`malformed output event from server: ${data.slice(0, 200)}`, {
      code: 'stream_error',
      requestId,
    })
  }
  return { data: obj.data }
}

function parseExitEvent(data: string, requestId: string | undefined): ApiExecExitEvent {
  const obj = parseJSONObject(data, requestId)
  if (typeof obj.exit_code !== 'number' || typeof obj.duration_ms !== 'number') {
    throw new StreamError(`malformed exit event from server: ${data.slice(0, 200)}`, {
      code: 'stream_error',
      requestId,
    })
  }
  return { exit_code: obj.exit_code, duration_ms: obj.duration_ms }
}

function parseErrorEvent(data: string, requestId: string | undefined): ApiErrorBody {
  const obj = parseJSONObject(data, requestId)
  if (typeof obj.error !== 'object' || obj.error === null || Array.isArray(obj.error)) {
    throw new StreamError(`malformed error event from server: ${data.slice(0, 200)}`, {
      code: 'stream_error',
      requestId,
    })
  }
  return obj as unknown as ApiErrorBody
}
