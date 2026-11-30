import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import {
  AuthenticationError,
  CommandExitError,
  CommandTimeoutError,
  Druido,
  InvalidArgumentError,
  type Sandbox,
  SandboxFileNotFoundError,
  SandboxNotFoundError,
} from '../../src/index.js'

const druido = inject('druido')
const skip = 'skip' in druido ? druido.skip : undefined
const provider = 'skip' in druido ? 'fake' : druido.provider

describe.skipIf(skip)(`Druido server (${provider} provider)`, () => {
  let client: Druido
  let sandbox: Sandbox

  beforeAll(async () => {
    if ('skip' in druido) return
    client = new Druido({ apiKey: druido.apiKey, baseUrl: druido.baseUrl })
    sandbox = await client.sandboxes.create({
      timeout: 120,
      env: { GREETING: 'hello' },
      metadata: { suite: 'ts-sdk-integration' },
      workloadType: 'sdk-test',
      routing: { strategy: 'priority', providers: [provider] },
    })
  })

  afterAll(async () => {
    await sandbox?.delete({ missingOk: true }).catch(() => {})
  })

  it('reports healthy and exposes routing metadata on create', async () => {
    expect(await client.health()).toEqual({ status: 'ok' })
    expect(sandbox.id).toMatch(/^sbx_[a-z2-7]+$/)
    expect(sandbox.provider).toBe(provider)
    expect(sandbox.routing?.strategy).toBe('priority')
    expect(sandbox.routing?.attempts.at(-1)).toMatchObject({ provider, success: true })
  })

  it('runs commands in collected JSON and SSE streaming modes', async () => {
    const r = await sandbox.exec('echo "$GREETING $WHO"; pwd', {
      env: { WHO: 'world' },
      cwd: '/tmp',
      label: 'greet',
    })
    expect(r.exitCode).toBe(0)
    expect(r.stdout).toBe('hello world\n/tmp\n')
    expect(r.stderr).toBe('')

    // Non-zero exit returns result by default; check: true throws CommandExitError.
    const rFail = await sandbox.exec('echo partial; echo bad >&2; exit 3')
    expect(rFail.exitCode).toBe(3)
    expect(rFail.stdout).toBe('partial\n')
    expect(rFail.stderr).toBe('bad\n')

    const exitErr = await sandbox.exec('echo partial; exit 7', { check: true }).catch((e) => e)
    expect(exitErr).toBeInstanceOf(CommandExitError)
    expect(exitErr.exitCode).toBe(7)
    expect(exitErr.stdout).toBe('partial\n')

    // SSE streaming with multi-byte UTF-8
    const out: string[] = []
    const err: string[] = []
    const rStream = await sandbox.exec('echo one; echo two >&2; printf "héllo 👋"', {
      onStdout: (d) => void out.push(d),
      onStderr: (d) => void err.push(d),
    })
    expect(out.join('')).toBe('one\nhéllo 👋')
    expect(err.join('')).toBe('two\n')
    expect(rStream.stdout).toBe('one\nhéllo 👋')
    expect(rStream.stderr).toBe('two\n')

    // Command timeout in both modes
    await expect(sandbox.exec('sleep 5', { timeout: 0.2 })).rejects.toBeInstanceOf(CommandTimeoutError)
    await expect(sandbox.exec('sleep 5', { timeout: 0.2, onStdout: () => {} })).rejects.toBeInstanceOf(
      CommandTimeoutError,
    )
  })

  it('round-trips text, binary, and streamed files and maps missing files', async () => {
    await sandbox.files.write('/tmp/dir/notes.txt', 'grüße\nline 2\n', { label: 'write-notes' })
    expect(await sandbox.files.readText('/tmp/dir/notes.txt', { label: 'read-notes' })).toBe('grüße\nline 2\n')
    expect((await sandbox.exec('cat /tmp/dir/notes.txt')).stdout).toBe('grüße\nline 2\n')

    const bytes = new Uint8Array(1024)
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256
    await sandbox.files.write('/tmp/all-bytes.bin', bytes)
    expect(await sandbox.files.readBytes('/tmp/all-bytes.bin')).toEqual(bytes)

    const stream = await sandbox.files.readStream('/tmp/all-bytes.bin')
    expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(bytes)

    const nf = await sandbox.files.readText('/does/not/exist').catch((e) => e)
    expect(nf).toBeInstanceOf(SandboxFileNotFoundError)
    expect(nf.code).toBe('not_found')
    expect(nf.statusCode).toBe(404)
    expect(nf.requestId).toMatch(/^req_/)
  })

  it('manages lifecycle, connects from another handle, lists, and queries providers & stats', async () => {
    const updated = await sandbox.setTimeout(600)
    expect(updated.timeoutS).toBe(600)
    const leftS = (updated.expiresAt.getTime() - Date.now()) / 1000
    expect(leftS).toBeGreaterThan(585)
    expect(leftS).toBeLessThanOrEqual(602)
    expect(await sandbox.isRunning()).toBe(true)

    const attached = await client.sandboxes.connect(sandbox.id)
    expect(attached.id).toBe(sandbox.id)
    expect(attached.routing).toBeUndefined()
    expect(await attached.files.readText('/tmp/dir/notes.txt')).toBe('grüße\nline 2\n')

    const listed = await client.sandboxes.list({ state: 'running', provider })
    expect(listed.map((s) => s.id)).toContain(sandbox.id)

    const providersRes = await client.providers.list({ window: 3600 })
    expect(providersRes.providers.map((p) => p.name)).toContain(provider)

    const stats = await client.stats.get({ groupBy: ['provider', 'workload_type', 'label'] })
    expect(stats.groupBy).toEqual(['provider', 'workload_type', 'label'])

    const overall = await client.stats.get({ groupBy: [] })
    expect(overall.groupBy).toEqual([])
  })

  it('deletes a sandbox, rejects ended connect, and rejects bad API keys', async () => {
    const sb = await client.sandboxes.create({ routing: { providers: [provider] } })
    expect(await sb.delete()).toBe(true)
    const info = await client.sandboxes.get(sb.id)
    expect(info.state).toBe('ended')
    expect(info.endReason).toBe('deleted')
    await expect(client.sandboxes.connect(sb.id)).rejects.toBeInstanceOf(SandboxNotFoundError)
    expect(await client.sandboxes.delete('sbx_doesnotexist', { missingOk: true })).toBe(false)

    if (!('skip' in druido)) {
      const badClient = new Druido({ apiKey: 'drd_wrong', baseUrl: druido.baseUrl })
      const authErr = await badClient.sandboxes.list().catch((e) => e)
      expect(authErr).toBeInstanceOf(AuthenticationError)
      expect(authErr.code).toBe('unauthorized')
      expect(authErr.statusCode).toBe(401)
    }
  })

  it('enforces or refuses network.egress="none" depending on provider capability', async () => {
    const create = client.sandboxes.create({
      timeout: 60,
      network: { egress: 'none' },
      routing: { providers: [provider] },
    })
    if (provider === 'fake') {
      const err = await create.catch((e) => e)
      expect(err).toBeInstanceOf(InvalidArgumentError)
      expect(err.code).toBe('unsupported')
      return
    }
    await using sb = await create
    expect((await sb.getInfo()).network).toEqual({ egress: 'none' })
    await sb.files.write('/tmp/offline.txt', 'ok')
    expect(await sb.files.readText('/tmp/offline.txt')).toBe('ok')
  })
})
