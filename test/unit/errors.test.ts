import { describe, expect, it } from 'vitest'
import {
  AuthenticationError,
  CommandExitError,
  CommandTimeoutError,
  ComputeLostRecoveredError,
  ConflictError,
  DruidoError,
  DruidoTimeoutError,
  errorFromEnvelope,
  InvalidArgumentError,
  MountFailedError,
  NoCandidatesError,
  NotFoundError,
  ProviderError,
  SandboxFileNotFoundError,
  SandboxNotFoundError,
  VolumeAttachedError,
  VolumeDirtyError,
  VolumeNotFoundError,
} from '../../src/errors.js'
import type { ExecResult, ServerErrorCode } from '../../src/types.js'

describe('errorFromEnvelope', () => {
  const cases: Array<[ServerErrorCode, typeof DruidoError]> = [
    ['unauthorized', AuthenticationError],
    ['invalid_argument', InvalidArgumentError],
    ['unsupported', InvalidArgumentError],
    ['template_unavailable', InvalidArgumentError],
    ['not_found', SandboxFileNotFoundError],
    ['sandbox_not_found', SandboxNotFoundError],
    ['volume_not_found', VolumeNotFoundError],
    ['conflict', ConflictError],
    ['volume_attached', VolumeAttachedError],
    ['volume_dirty', VolumeDirtyError],
    ['compute_lost_recovered', ComputeLostRecoveredError],
    ['timeout', DruidoTimeoutError],
    ['command_timeout', CommandTimeoutError],
    ['provider_error', ProviderError],
    ['mount_failed', MountFailedError],
    ['no_candidates', NoCandidatesError],
    ['internal', DruidoError],
    ['canceled', DruidoError],
  ]

  it.each(cases)('maps wire code %s to %s', (code, Expected) => {
    const err = errorFromEnvelope(
      { error: { code, message: 'boom', class: 'user_error' } },
      { statusCode: 500, requestId: 'req_123' },
    )
    expect(err.constructor).toBe(Expected)
    expect(err).toBeInstanceOf(DruidoError)
    expect(err.code).toBe(code)
    expect(err.errorClass).toBe('user_error')
    expect(err.statusCode).toBe(500)
    expect(err.requestId).toBe('req_123')
    expect(err.message).toBe('boom')
  })

  it('parses recovery details on ComputeLostRecoveredError and preserves subclass hierarchy', () => {
    const err = errorFromEnvelope(
      {
        error: {
          code: 'compute_lost_recovered',
          message: 'compute died mid-exec',
          class: 'provider_error',
          recovery: {
            recovered: true,
            provider: 'daytona',
            compute_generation: 2,
            volume_dirty: true,
            partial_stdout: 'step 1\n',
            partial_stderr: 'oom\n',
          },
        },
      },
      { statusCode: 409, requestId: 'req_rec' },
    )
    expect(err).toBeInstanceOf(ComputeLostRecoveredError)
    expect(err).toBeInstanceOf(ConflictError)
    expect((err as ComputeLostRecoveredError).recovery).toEqual({
      recovered: true,
      provider: 'daytona',
      computeGeneration: 2,
      volumeDirty: true,
      partialStdout: 'step 1\n',
      partialStderr: 'oom\n',
    })
  })

  it('guards against Object.prototype keys like toString and falls back on status/class', () => {
    const protoErr = errorFromEnvelope(
      { error: { code: 'toString' as ServerErrorCode, message: 'weird', class: 'provider_error' } },
      { statusCode: 599 },
    )
    expect(protoErr).toBeInstanceOf(ProviderError)

    const htmlErr = errorFromEnvelope(undefined, { statusCode: 404, fallbackMessage: '<html>404</html>' })
    expect(htmlErr).toBeInstanceOf(NotFoundError)
  })

  it('preserves subclass hierarchy and CommandExitError fields', () => {
    const res: ExecResult = {
      stdout: 'out',
      stderr: 'err',
      exitCode: 7,
      durationMs: 14.5,
      stdoutTruncated: true,
      stderrTruncated: true,
      provider: 'e2b',
      computeGeneration: 3,
      recovered: true,
    }
    const err = new CommandExitError(res, { requestId: 'req_xyz' })
    expect(err).toBeInstanceOf(DruidoError)
    expect(err.code).toBe('exit_code')
    expect(err.result).toEqual(res)
    expect(err.exitCode).toBe(7)
    expect(err.stdout).toBe('out')
    expect(err.stderr).toBe('err')
    expect(err.durationMs).toBe(14.5)
    expect(err.stdoutTruncated).toBe(true)
    expect(err.stderrTruncated).toBe(true)
    expect(err.provider).toBe('e2b')
    expect(err.computeGeneration).toBe(3)
    expect(err.recovered).toBe(true)
    expect(err.requestId).toBe('req_xyz')
  })
})
