import { describe, expect, it } from 'vitest'
import {
  AuthenticationError,
  CommandExitError,
  CommandTimeoutError,
  ConflictError,
  DruidoError,
  DruidoTimeoutError,
  errorFromEnvelope,
  InvalidArgumentError,
  NoCandidatesError,
  NotFoundError,
  ProviderError,
  SandboxFileNotFoundError,
  SandboxNotFoundError,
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
    ['conflict', ConflictError],
    ['timeout', DruidoTimeoutError],
    ['command_timeout', CommandTimeoutError],
    ['provider_error', ProviderError],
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
    expect(err.requestId).toBe('req_xyz')
  })
})
