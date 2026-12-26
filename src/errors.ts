import type { ApiErrorBody, ApiRecoveryDetails } from './api.js'
import type { ErrorClass, ErrorCode, ExecResult, RecoveryDetails, ServerErrorCode } from './types.js'

export interface DruidoErrorDetails {
  code?: ErrorCode | (string & {})
  errorClass?: ErrorClass | (string & {})
  statusCode?: number
  requestId?: string
  recovery?: RecoveryDetails
  cause?: unknown
}

/**
 * Base class for every error thrown by the Druido SDK (except `AbortError`
 * when you abort a call with your own `AbortSignal`).
 */
export class DruidoError extends Error {
  readonly code?: ErrorCode | (string & {})
  readonly errorClass?: ErrorClass | (string & {})
  readonly statusCode?: number
  readonly requestId?: string

  constructor(message: string, details: DruidoErrorDetails = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = new.target.name
    this.code = details.code
    this.errorClass = details.errorClass
    this.statusCode = details.statusCode
    this.requestId = details.requestId
  }
}

/** Missing, unknown, or revoked API key (HTTP 401, code `unauthorized`). */
export class AuthenticationError extends DruidoError {}

/** Invalid input (`invalid_argument`), unsupported option (`unsupported`), or unavailable template. */
export class InvalidArgumentError extends DruidoError {}

/** Base class for HTTP 404 resource-not-found errors. */
export class NotFoundError extends DruidoError {}

/** Sandbox does not exist, belongs to another API key, or has ended (`sandbox_not_found`). */
export class SandboxNotFoundError extends NotFoundError {}

/** File or directory was not found inside the sandbox (`not_found`). */
export class SandboxFileNotFoundError extends NotFoundError {}

/** Volume does not exist, belongs to another org, or has been deleted (`volume_not_found`). */
export class VolumeNotFoundError extends NotFoundError {}

/** Base class for HTTP 409 conflict errors. */
export class ConflictError extends DruidoError {}

/** Volume is still attached to a running sandbox (`volume_attached`). */
export class VolumeAttachedError extends ConflictError {}

/** Volume requires explicit sync or checkpoint recovery before use (`volume_dirty`). */
export class VolumeDirtyError extends ConflictError {}

/**
 * Compute died mid-exec and was automatically fenced and replaced
 * (`compute_lost_recovered`, HTTP 409). The command was not replayed.
 */
export class ComputeLostRecoveredError extends ConflictError {
  readonly recovery?: RecoveryDetails

  constructor(message: string, details: DruidoErrorDetails = {}) {
    super(message, details)
    this.recovery = details.recovery
  }
}

/** Provider deadline or SDK HTTP request timeout elapsed. */
export class DruidoTimeoutError extends DruidoError {}

/** Command ran past its own `timeout` (HTTP 504 `command_timeout`, class `user_error`). */
export class CommandTimeoutError extends DruidoTimeoutError {}

/** Upstream provider failed (HTTP 502, code `provider_error`). */
export class ProviderError extends DruidoError {}

/** Mounting a durable volume onto compute failed (HTTP 502, code `mount_failed`). */
export class MountFailedError extends ProviderError {}

/** Router found no provider able to serve the request (HTTP 503, code `no_candidates`). */
export class NoCandidatesError extends DruidoError {}

/** Network-level transport error (DNS, connection refused, reset). */
export class APIConnectionError extends DruidoError {}

/** Malformed or prematurely closed SSE stream. */
export class StreamError extends DruidoError {}

/**
 * Thrown by `sb.exec(..., { check: true })` when a command exits with a
 * non-zero exit code. Carries the full {@link ExecResult}.
 */
export class CommandExitError extends DruidoError implements ExecResult {
  readonly result: ExecResult
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
  readonly durationMs: number
  readonly stdoutTruncated: boolean
  readonly stderrTruncated: boolean
  readonly provider?: string
  readonly computeGeneration?: number
  readonly recovered?: boolean

  constructor(result: ExecResult, details: { requestId?: string } = {}) {
    super(`command exited with status ${result.exitCode}`, {
      code: 'exit_code',
      requestId: details.requestId,
    })
    this.result = result
    this.exitCode = result.exitCode
    this.stdout = result.stdout
    this.stderr = result.stderr
    this.durationMs = result.durationMs
    this.stdoutTruncated = result.stdoutTruncated
    this.stderrTruncated = result.stderrTruncated
    if (result.provider !== undefined) this.provider = result.provider
    if (result.computeGeneration !== undefined) this.computeGeneration = result.computeGeneration
    if (result.recovered !== undefined) this.recovered = result.recovered
  }
}

// Exhaustive over ServerErrorCode so adding a new wire code in spec/openapi.yaml
// fails `tsc` until mapped here.
const BY_CODE_RECORD: Record<ServerErrorCode, typeof DruidoError | undefined> = {
  unauthorized: AuthenticationError,
  invalid_argument: InvalidArgumentError,
  unsupported: InvalidArgumentError,
  template_unavailable: InvalidArgumentError,
  not_found: SandboxFileNotFoundError,
  sandbox_not_found: SandboxNotFoundError,
  volume_not_found: VolumeNotFoundError,
  conflict: ConflictError,
  volume_attached: VolumeAttachedError,
  volume_dirty: VolumeDirtyError,
  compute_lost_recovered: ComputeLostRecoveredError,
  timeout: DruidoTimeoutError,
  command_timeout: CommandTimeoutError,
  provider_error: ProviderError,
  mount_failed: MountFailedError,
  no_candidates: NoCandidatesError,
  internal: undefined,
  canceled: undefined,
}

// Maps (not object literals) so wire keys like `toString` cannot hit Object.prototype.
const BY_CODE = new Map<string, typeof DruidoError>(
  Object.entries(BY_CODE_RECORD).filter((entry): entry is [string, typeof DruidoError] => entry[1] !== undefined),
)

const BY_STATUS = new Map<number, typeof DruidoError>([
  [400, InvalidArgumentError],
  [401, AuthenticationError],
  [404, NotFoundError],
  [409, ConflictError],
  [413, InvalidArgumentError],
  [502, ProviderError],
  [503, NoCandidatesError],
  [504, DruidoTimeoutError],
])

const BY_CLASS = new Map<string, typeof DruidoError>([
  ['timeout', DruidoTimeoutError],
  ['provider_error', ProviderError],
])

function toRecoveryDetails(r: ApiRecoveryDetails | undefined): RecoveryDetails | undefined {
  if (!r) return undefined
  const out: RecoveryDetails = {
    recovered: r.recovered,
    provider: r.provider,
    computeGeneration: r.compute_generation,
    volumeDirty: r.volume_dirty,
  }
  if (r.partial_stdout !== undefined) out.partialStdout = r.partial_stdout
  if (r.partial_stderr !== undefined) out.partialStderr = r.partial_stderr
  return out
}

/** Maps a Druido error envelope (JSON response or SSE `error` event) to a typed error. */
export function errorFromEnvelope(
  body: ApiErrorBody | undefined,
  meta: { statusCode?: number; requestId?: string; fallbackMessage?: string } = {},
): DruidoError {
  const e = body?.error
  const code = e?.code
  const details: DruidoErrorDetails = {
    code,
    errorClass: e?.class,
    statusCode: meta.statusCode,
    requestId: meta.requestId,
    recovery: toRecoveryDetails(e?.recovery),
  }
  const message =
    e?.message ||
    meta.fallbackMessage ||
    (meta.statusCode ? `request failed with HTTP ${meta.statusCode}` : 'request failed')

  const Cls =
    (code && BY_CODE.get(code)) ||
    (meta.statusCode && BY_STATUS.get(meta.statusCode)) ||
    (e?.class && BY_CLASS.get(e.class)) ||
    DruidoError
  return new Cls(message, details)
}
