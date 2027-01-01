import { afterEach, describe, expect, it } from 'vitest'
import {
  APIConnectionError,
  AuthenticationError,
  CommandExitError,
  CommandTimeoutError,
  ConflictError,
  Druido,
  DruidoError,
  DruidoTimeoutError,
  InvalidArgumentError,
  SandboxFileNotFoundError,
  SandboxNotFoundError,
  StreamError,
} from '../../src/index.js'
import { type MockServer, sendJson, startMockServer } from './mock-server.js'

function sandboxPayload(overrides: Record<string, unknown> = {}) {
  const now = new Date()
  const expires = new Date(now.getTime() + 300_000)
  return {
    id: 'sbx_ts123',
    provider: 'docker',
    region: 'us-east',
    state: 'running',
    template: 'base',
    cpu: 2,
    memory_mb: 1024,
    timeout_s: 300,
    workload_type: 'default',
    metadata: { env: 'test' },
    strategy: 'priority',
    routing_decision_id: 'dec_1',
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    expires_at: expires.toISOString(),
    network: { egress: 'allow' },
    sizing: {
      requested: { cpu: 2 },
      effective: { cpu: 2, memory_mb: 1024 },
      source: 'request',
      fits: true,
    },
    ...overrides,
  }
}

function createPayload(overrides: Record<string, unknown> = {}) {
  return {
    ...sandboxPayload(overrides),
    cold: false,
    routing: {
      decision_id: 'dec_1',
      strategy: 'priority',
      explored: false,
      candidates: [
        {
          provider: 'docker',
          score: -1,
          sizing: { effective: { cpu: 2, memory_mb: 1024 }, source: 'request', fits: true },
        },
      ],
      attempts: [{ provider: 'docker', success: true, latency_ms: 42.5 }],
      router_overhead_ms: 1.2,
    },
  }
}

describe('Druido client', () => {
  const servers: MockServer[] = []
  afterEach(async () => {
    while (servers.length > 0) await servers.pop()!.close()
  })

  it('requires an API key when neither option nor DRUIDO_API_KEY is set', () => {
    const prev = process.env.DRUIDO_API_KEY
    delete process.env.DRUIDO_API_KEY
    try {
      expect(() => new Druido()).toThrow(AuthenticationError)
    } finally {
      if (prev !== undefined) process.env.DRUIDO_API_KEY = prev
    }
  })

  it('creates a sandbox with default routing and plain timeout in seconds', async () => {
    let seenBody: any
    let deleted = false
    const srv = await startMockServer((req, res) => {
      if (req.method === 'GET' && req.path === '/healthz') {
        expect(req.headers.authorization).toBeUndefined()
        return sendJson(res, 200, { status: 'ok' })
      }
      if (req.method === 'POST' && req.path === '/v1/sandboxes') {
        seenBody = req.json()
        return sendJson(res, 201, createPayload({ timeout_s: 121 }))
      }
      if (req.method === 'DELETE' && req.path === '/v1/sandboxes/sbx_ts123') {
        deleted = true
        res.writeHead(204)
        res.end()
        return
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({
      apiKey: 'drd_test',
      baseUrl: `${srv.baseUrl}///`,
      defaultRouting: { strategy: 'cheapest', providers: ['docker', 'e2b'] },
      defaultWorkloadType: 'eval',
    })

    expect(await client.health()).toEqual({ status: 'ok' })

    {
      await using sb = await client.sandboxes.create({
        template: 'python:3.12',
        cpu: 2,
        memoryMb: 1024,
        timeout: 120.2,
        env: { A: '1' },
        metadata: { k: 'v' },
      })
      expect(sb.id).toBe('sbx_ts123')
      expect(sb.provider).toBe('docker')
      expect(sb.region).toBe('us-east')
      expect(sb.routing?.decisionId).toBe('dec_1')
      expect(sb.routing?.sizing?.fits).toBe(true)
    }

    expect(deleted).toBe(true)
    expect(seenBody).toEqual({
      template: 'python:3.12',
      cpu: 2,
      memory_mb: 1024,
      timeout_s: 121,
      env: { A: '1' },
      metadata: { k: 'v' },
      workload_type: 'eval',
      routing: { strategy: 'cheapest', providers: ['docker', 'e2b'] },
    })
  })

  it('fails closed and deletes sandbox when server ignores network.egress="none"', async () => {
    const deleted: string[] = []
    const srv = await startMockServer((req, res) => {
      if (req.method === 'POST' && req.path === '/v1/sandboxes') {
        return sendJson(res, 201, createPayload({ network: { egress: 'allow' } }))
      }
      if (req.method === 'DELETE') {
        deleted.push(req.path)
        res.writeHead(204).end()
        return
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })
    const err = await client.sandboxes.create({ network: { egress: 'none' } }).catch((e) => e)
    expect(err).toBeInstanceOf(DruidoError)
    expect(err.code).toBe('unsupported')
    expect(deleted).toEqual(['/v1/sandboxes/sbx_ts123'])
  })

  it('connects only to non-ended sandboxes and extends timeout only when longer', async () => {
    const timeoutCalls: any[] = []
    let currentState = 'running'
    const srv = await startMockServer((req, res) => {
      if (req.method === 'GET' && req.path === '/v1/sandboxes/sbx_1') {
        const exp = new Date(Date.now() + 60_000).toISOString()
        return sendJson(res, 200, sandboxPayload({ id: 'sbx_1', state: currentState, expires_at: exp }))
      }
      if (req.method === 'POST' && req.path === '/v1/sandboxes/sbx_1/timeout') {
        const body = req.json()
        timeoutCalls.push(body)
        return sendJson(res, 200, sandboxPayload({ id: 'sbx_1', timeout_s: (body as any).timeout_s }))
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })
    const sb1 = await client.sandboxes.connect('sbx_1', { timeout: 30 })
    expect(sb1.routing).toBeUndefined()
    expect(timeoutCalls).toEqual([])

    await client.sandboxes.connect('sbx_1', { timeout: 300 })
    expect(timeoutCalls).toEqual([{ timeout_s: 300 }])

    currentState = 'ended'
    await expect(client.sandboxes.connect('sbx_1')).rejects.toBeInstanceOf(SandboxNotFoundError)
  })

  it('exec returns ExecResult by default and throws CommandExitError when check: true', async () => {
    const seenBodies: any[] = []
    const srv = await startMockServer((req, res) => {
      if (req.path === '/v1/sandboxes') return sendJson(res, 201, createPayload())
      if (req.path === '/v1/sandboxes/sbx_ts123/exec') {
        seenBodies.push(req.json())
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Request-Id': 'req_exec' })
        res.end(
          JSON.stringify({
            stdout: 'partial\n',
            stderr: 'bad\n',
            exit_code: 3,
            duration_ms: 15,
            stdout_truncated: true,
          }),
        )
        return
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })
    const sb = await client.sandboxes.create()

    const res = await sb.exec('exit 3', { timeout: 1.5, cwd: '/tmp', env: { X: '1' }, label: 'step-1' })
    expect(res).toEqual({
      stdout: 'partial\n',
      stderr: 'bad\n',
      exitCode: 3,
      durationMs: 15,
      stdoutTruncated: true,
      stderrTruncated: false,
    })
    expect(seenBodies[0]).toEqual({
      cmd: 'exit 3',
      shell: 'auto',
      timeout_ms: 1500,
      cwd: '/tmp',
      env: { X: '1' },
      label: 'step-1',
    })

    const err = await sb.exec('exit 3', { timeout: 0, check: true }).catch((e) => e)
    expect(err).toBeInstanceOf(CommandExitError)
    expect(err.exitCode).toBe(3)
    expect(err.stdoutTruncated).toBe(true)
    expect(err.requestId).toBe('req_exec')
    expect(seenBodies[1].timeout_ms).toBe(86_400_000)
  })

  it('streams SSE exec, propagates callback errors unwrapped, and maps SSE errors', async () => {
    let mode: 'ok' | 'nonzero' | 'err' | 'trunc' = 'ok'
    const srv = await startMockServer((req, res) => {
      if (req.path === '/v1/sandboxes') return sendJson(res, 201, createPayload())
      if (req.path === '/v1/sandboxes/sbx_ts123/exec') {
        expect(req.headers.accept).toBe('text/event-stream')
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Request-Id': 'req_sse' })
        if (mode === 'ok') {
          res.write(': keepalive\n')
          res.write('event: stdout\ndata: {"data":"hello "}\n\n')
          res.write('event: stderr\ndata: {"data":"warn\\n"}\n\n')
          res.write('event: stdout\ndata: {"data":"world\\n"}\n\n')
          res.write('event: exit\ndata: {"exit_code":0,"duration_ms":21.5}\n\n')
        } else if (mode === 'nonzero') {
          res.write('event: stderr\ndata: {"data":"failed\\n"}\n\n')
          res.write('event: exit\ndata: {"exit_code":4,"duration_ms":9.5}\n\n')
        } else if (mode === 'err') {
          res.write(
            'event: error\ndata: {"error":{"code":"command_timeout","message":"timed out","class":"user_error"}}\n\n',
          )
        } else {
          res.write('event: stdout\ndata: {"data":"hi"}\n\n')
        }
        res.end()
        return
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })
    const sb = await client.sandboxes.create()

    const out: string[] = []
    const err: string[] = []
    const res = await sb.exec('echo hi', {
      onStdout: (d) => void out.push(d),
      onStderr: (d) => void err.push(d),
    })
    expect(out).toEqual(['hello ', 'world\n'])
    expect(err).toEqual(['warn\n'])
    expect(res.stdout).toBe('hello world\n')
    expect(res.stderr).toBe('warn\n')

    mode = 'nonzero'
    const sseExitErr = await sb.exec('exit 4', { onStderr: () => {}, check: true }).catch((e) => e)
    expect(sseExitErr).toBeInstanceOf(CommandExitError)
    expect(sseExitErr.exitCode).toBe(4)
    expect(sseExitErr.stderr).toBe('failed\n')
    expect(sseExitErr.requestId).toBe('req_sse')

    mode = 'ok'
    class BoomError extends Error {}
    await expect(
      sb.exec('echo hi', {
        onStdout: () => {
          throw new BoomError('caller boom')
        },
      }),
    ).rejects.toBeInstanceOf(BoomError)

    mode = 'err'
    const tErr = await sb.exec('sleep 10', { onStdout: () => {} }).catch((e) => e)
    expect(tErr).toBeInstanceOf(CommandTimeoutError)
    expect(tErr.requestId).toBe('req_sse')

    mode = 'trunc'
    await expect(sb.exec('echo hi', { onStdout: () => {} })).rejects.toBeInstanceOf(StreamError)
  })

  it('reads, streams, and writes files and maps missing files to SandboxFileNotFoundError', async () => {
    const store = new Map<string, Buffer>()
    const srv = await startMockServer((req, res) => {
      if (req.path === '/v1/sandboxes') return sendJson(res, 201, createPayload())
      if (req.path === '/v1/sandboxes/sbx_ts123/files') {
        const p = req.query.get('path') ?? ''
        if (req.method === 'PUT') {
          store.set(p, req.body)
          res.writeHead(204).end()
          return
        }
        if (req.method === 'GET') {
          const data = store.get(p)
          if (!data) {
            return sendJson(res, 404, { error: { code: 'not_found', message: 'missing', class: 'user_error' } })
          }
          res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
          res.end(data)
          return
        }
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })
    const sb = await client.sandboxes.create()

    await sb.files.write('/tmp/a.txt', 'héllo')
    expect(await sb.files.readText('/tmp/a.txt')).toBe('héllo')

    const bin = new Uint8Array([0, 1, 255])
    await sb.files.write('/tmp/b.bin', bin)
    expect(await sb.files.readBytes('/tmp/b.bin')).toEqual(bin)

    const stream = await sb.files.readStream('/tmp/b.bin')
    expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(bin)

    await expect(sb.files.readText('/nope')).rejects.toBeInstanceOf(SandboxFileNotFoundError)
  })

  it('retries only idempotent GET network failures and never POST', async () => {
    let getCalls = 0
    let postCalls = 0
    const customFetch: typeof fetch = async (input, init) => {
      const method = init?.method ?? 'GET'
      if (method === 'GET') {
        getCalls++
        if (getCalls === 1) throw new TypeError('connection refused')
        return new Response(JSON.stringify({ sandboxes: [sandboxPayload()] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      postCalls++
      throw new TypeError(`never retry ${String(input)}`)
    }

    const client = new Druido({ apiKey: 'drd_test', baseUrl: 'http://druido.local', retries: 2, fetch: customFetch })
    const items = await client.sandboxes.list()
    expect(items).toHaveLength(1)
    expect(getCalls).toBe(2)

    await expect(client.sandboxes.create()).rejects.toBeInstanceOf(APIConnectionError)
    expect(postCalls).toBe(1)
  })

  it('fetches providers and stats (including empty groupBy=[]) and validates inputs', async () => {
    let statsRawUrl = ''
    const srv = await startMockServer((req, res) => {
      if (req.path === '/v1/providers') {
        expect(req.query.get('window_s')).toBe('600')
        return sendJson(res, 200, {
          window_s: 600,
          providers: [
            {
              name: 'docker',
              health: 'ok',
              capabilities: {
                streaming_exec: true,
                exec_env: true,
                exec_cwd: true,
                exec_timeout: true,
                set_timeout: true,
                files: true,
                default_template: 'python:3.12-slim',
                max_cpu: 0,
                max_memory_mb: 0,
                max_timeout_s: 0,
                egress_none: true,
                host_isolated: true,
              },
              regions: [],
              routing: { state: 'closed' },
              stats: [],
              warnings: [],
            },
          ],
          telemetry: { enqueued: 10, written: 10, failed: 0, dropped: 0, queued: 0 },
        })
      }
      if (req.path === '/v1/stats') {
        statsRawUrl = req.url
        return sendJson(res, 200, {
          since: '2026-01-01T00:00:00Z',
          until: '2026-01-02T00:00:00Z',
          group_by: [],
          operations: [],
          cost: [],
          cold_warm: [],
          strategies: [],
        })
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })
    const prov = await client.providers.list({ window: 600 })
    expect(prov.windowS).toBe(600)
    expect(prov.providers[0]?.name).toBe('docker')
    expect(prov.telemetry?.written).toBe(10)

    const stats = await client.stats.get({ since: new Date('2026-01-01T00:00:00Z'), groupBy: [] })
    expect(stats.groupBy).toEqual([])
    expect(statsRawUrl).toContain('group_by=')

    await expect(client.sandboxes.setTimeout('sbx_1', 0)).rejects.toBeInstanceOf(InvalidArgumentError)
    await expect(client.providers.list({ window: 0 })).rejects.toBeInstanceOf(InvalidArgumentError)
    await expect(client.sandboxes.create({ network: { egress: 'allow', extra: true } as any })).rejects.toBeInstanceOf(
      InvalidArgumentError,
    )

    // Request timeout and conflict checks
    const slowSrv = await startMockServer((_req, _res) => {
      // intentionally hang
    })
    servers.push(slowSrv)
    const fastTimeoutClient = new Druido({ apiKey: 'drd_test', baseUrl: slowSrv.baseUrl, requestTimeout: 0.05 })
    const timeoutErr = await fastTimeoutClient.sandboxes.list().catch((e) => e)
    expect(timeoutErr).toBeInstanceOf(DruidoTimeoutError)
    expect(timeoutErr.code).toBe('request_timeout')

    // Conflict check via stopped sandbox
    const stoppedSrv = await startMockServer((req, res) => {
      if (req.path === '/v1/sandboxes') return sendJson(res, 201, createPayload())
      if (req.method === 'GET') return sendJson(res, 200, sandboxPayload({ state: 'stopped' }))
      return sendJson(res, 409, { error: { code: 'conflict', message: 'stopped', class: 'user_error' } })
    })
    servers.push(stoppedSrv)
    const stoppedClient = new Druido({ apiKey: 'drd_test', baseUrl: stoppedSrv.baseUrl })
    const sb = await stoppedClient.sandboxes.create()
    expect(await sb.isRunning()).toBe(false)
    await expect(sb.exec('echo hi')).rejects.toBeInstanceOf(ConflictError)
  })
})
