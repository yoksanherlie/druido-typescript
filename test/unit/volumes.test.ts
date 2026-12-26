import { afterEach, describe, expect, it } from 'vitest'
import {
  APIConnectionError,
  ComputeLostRecoveredError,
  Druido,
  type ExecMigratedEvent,
  type ExecRetryEvent,
  InvalidArgumentError,
  VolumeNotFoundError,
} from '../../src/index.js'
import { type MockServer, sendJson, startMockServer } from './mock-server.js'

function volumePayload(overrides: Record<string, unknown> = {}) {
  const now = '2026-12-26T10:00:00Z'
  return {
    id: 'vol_abc123',
    name: 'workspace',
    backend: 'archil',
    region: 'aws-us-east-1',
    credential_source: 'byok',
    state: 'ready',
    lease_epoch: 2,
    active_sandbox_id: 'sbx_p1',
    dirty: false,
    last_synced_at: now,
    last_checkpoint: 'chk_v1',
    metadata: { team: 'infra' },
    created_at: now,
    updated_at: now,
    ...overrides,
  }
}

function sandboxPayload(overrides: Record<string, unknown> = {}) {
  const now = new Date().toISOString()
  return {
    id: 'sbx_p1',
    provider: 'e2b',
    region: 'us-east-1',
    state: 'running',
    template: 'base',
    cpu: 2,
    memory_mb: 1024,
    timeout_s: 300,
    workload_type: 'default',
    metadata: {},
    strategy: 'priority',
    created_at: now,
    updated_at: now,
    expires_at: new Date(Date.now() + 300_000).toISOString(),
    network: { egress: 'allow' },
    mounts: [{ volume_id: 'vol_abc123', path: '/workspace', mode: 'rw_exclusive', subpath: 'repo', lease_epoch: 2 }],
    compute_generation: 1,
    failover_count: 0,
    portability: {
      auto_failover: true,
      sync_after_exec: true,
      checkpoint_before_exec: false,
      max_failovers: 3,
    },
    ...overrides,
  }
}

function routingSummary(overrides: Record<string, unknown> = {}) {
  return {
    decision_id: 'dec_2',
    strategy: 'reliable',
    explored: false,
    candidates: [{ provider: 'daytona', score: 0.99 }],
    attempts: [{ provider: 'daytona', success: true, latency_ms: 120 }],
    router_overhead_ms: 1.5,
    ...overrides,
  }
}

describe('Volumes and portability', () => {
  const servers: MockServer[] = []
  afterEach(async () => {
    while (servers.length > 0) await servers.pop()!.close()
  })

  it('supports volume lifecycle, checkpoints, and direct file operations', async () => {
    let seenCreate: unknown
    let seenDeleteQuery = ''
    let seenListFilesUrl = ''
    const files = new Map<string, Buffer>()

    const srv = await startMockServer((req, res) => {
      if (req.method === 'POST' && req.path === '/v1/volumes') {
        seenCreate = req.json()
        return sendJson(res, 201, volumePayload())
      }
      if (req.method === 'GET' && req.path === '/v1/volumes') {
        expect(req.query.get('backend')).toBe('archil')
        expect(req.query.get('state')).toBe('ready')
        expect(req.query.get('limit')).toBe('25')
        return sendJson(res, 200, { volumes: [volumePayload()] })
      }
      if (req.method === 'GET' && req.path === '/v1/volumes/vol_abc123') {
        return sendJson(res, 200, volumePayload())
      }
      if (req.method === 'POST' && req.path === '/v1/volumes/vol_abc123/sync') {
        return sendJson(res, 200, volumePayload({ dirty: false }))
      }
      if (req.method === 'POST' && req.path === '/v1/volumes/vol_abc123/checkpoints') {
        expect(req.json()).toEqual({ name: 'snap-1' })
        return sendJson(res, 201, {
          id: 'chk_123',
          volume_id: 'vol_abc123',
          name: 'snap-1',
          created_at: '2026-12-26T10:05:00Z',
        })
      }
      if (req.method === 'GET' && req.path === '/v1/volumes/vol_abc123/checkpoints') {
        return sendJson(res, 200, {
          checkpoints: [{ id: 'chk_123', volume_id: 'vol_abc123', name: 'snap-1', created_at: '2026-12-26T10:05:00Z' }],
        })
      }
      if (req.path === '/v1/volumes/vol_abc123/files') {
        if (req.method === 'PUT') {
          expect(req.headers['content-type']).toBe('application/octet-stream')
          files.set(req.query.get('path') ?? '', req.body)
          res.writeHead(204).end()
          return
        }
        if (req.method === 'GET' && req.query.has('path')) {
          expect(req.headers.accept).toBe('application/octet-stream')
          const data = files.get(req.query.get('path') ?? '')
          if (!data) {
            return sendJson(res, 404, { error: { code: 'not_found', message: 'missing', class: 'user_error' } })
          }
          res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(data)
          return
        }
        if (req.method === 'GET') {
          seenListFilesUrl = req.url
          expect(req.headers.accept).toBe('application/json')
          return sendJson(res, 200, {
            entries: [
              { path: 'app/state.txt', is_dir: false, size: 5, mod_time: '2026-12-26T10:05:00Z' },
              { path: 'app/sub', is_dir: true, size: 0 },
            ],
          })
        }
      }
      if (req.method === 'DELETE' && req.path === '/v1/volumes/vol_abc123') {
        seenDeleteQuery = req.query.toString()
        res.writeHead(204).end()
        return
      }
      if (req.method === 'DELETE' && req.path === '/v1/volumes/vol_missing') {
        return sendJson(res, 404, {
          error: { code: 'volume_not_found', message: 'not found', class: 'user_error' },
        })
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })

    const vol = await client.volumes.create({
      name: 'workspace',
      backend: 'archil',
      region: 'aws-us-east-1',
      metadata: { team: 'infra' },
      fromVolumeId: 'vol_src',
      fromCheckpoint: 'base',
    })
    expect(seenCreate).toEqual({
      name: 'workspace',
      backend: 'archil',
      region: 'aws-us-east-1',
      metadata: { team: 'infra' },
      from_volume_id: 'vol_src',
      from_checkpoint: 'base',
    })
    expect(vol.credentialSource).toBe('byok')
    expect(vol.leaseEpoch).toBe(2)
    expect(vol.activeSandboxId).toBe('sbx_p1')
    expect(vol.lastSyncedAt).toBeInstanceOf(Date)

    expect(await client.volumes.list({ backend: 'archil', state: 'ready', limit: 25 })).toHaveLength(1)
    expect((await client.volumes.get('vol_abc123')).id).toBe('vol_abc123')
    expect((await client.volumes.sync('vol_abc123')).dirty).toBe(false)

    const chk = await client.volumes.createCheckpoint('vol_abc123', 'snap-1')
    expect(chk).toEqual({
      id: 'chk_123',
      volumeId: 'vol_abc123',
      name: 'snap-1',
      createdAt: new Date('2026-12-26T10:05:00Z'),
    })
    expect(await client.volumes.listCheckpoints('vol_abc123')).toHaveLength(1)

    await client.volumes.writeFile('vol_abc123', 'app/state.txt', 'hello')
    expect(new TextDecoder().decode(await client.volumes.readFile('vol_abc123', 'app/state.txt'))).toBe('hello')
    const entries = await client.volumes.listFiles('vol_abc123', 'app')
    expect(seenListFilesUrl).toBe('/v1/volumes/vol_abc123/files?dir=app')
    expect(entries).toEqual([
      { path: 'app/state.txt', isDir: false, size: 5, modTime: new Date('2026-12-26T10:05:00Z') },
      { path: 'app/sub', isDir: true, size: 0 },
    ])

    await client.volumes.listFiles('vol_abc123')
    expect(seenListFilesUrl).toBe('/v1/volumes/vol_abc123/files')

    expect(await client.volumes.delete('vol_abc123', { force: true })).toBe(true)
    expect(seenDeleteQuery).toBe('force=true')
    expect(await client.volumes.delete('vol_missing', { missingOk: true })).toBe(false)
    await expect(client.volumes.delete('vol_missing')).rejects.toBeInstanceOf(VolumeNotFoundError)

    await expect(client.volumes.list({ limit: 0 })).rejects.toBeInstanceOf(InvalidArgumentError)
    await expect(client.volumes.create({ name: 'a'.repeat(65) })).rejects.toBeInstanceOf(InvalidArgumentError)
    await expect(client.volumes.create({ fromCheckpoint: 'snap-1' })).rejects.toBeInstanceOf(InvalidArgumentError)
    await expect(client.volumes.createCheckpoint('vol_abc123', '  ')).rejects.toBeInstanceOf(InvalidArgumentError)
    await expect(client.volumes.createCheckpoint('vol_abc123', 'c'.repeat(65))).rejects.toBeInstanceOf(
      InvalidArgumentError,
    )
    await expect(client.volumes.readFile('vol_abc123', '')).rejects.toBeInstanceOf(InvalidArgumentError)
  })

  it('creates portable sandboxes, migrates, recovers, and maps volume capability fields', async () => {
    let seenCreate: unknown
    let seenMigrate: unknown
    let seenRecover: unknown

    const srv = await startMockServer((req, res) => {
      if (req.method === 'POST' && req.path === '/v1/sandboxes') {
        seenCreate = req.json()
        return sendJson(res, 201, { ...sandboxPayload(), cold: false, routing: routingSummary() })
      }
      if (req.method === 'GET' && req.path === '/v1/sandboxes/sbx_p1') {
        return sendJson(res, 200, sandboxPayload())
      }
      if (req.method === 'POST' && req.path === '/v1/sandboxes/sbx_p1/migrate') {
        seenMigrate = req.json()
        return sendJson(res, 200, {
          sandbox: sandboxPayload({ provider: 'daytona', region: 'us-west', compute_generation: 2 }),
          routing: routingSummary(),
          previous_provider: 'e2b',
          compute_generation: 2,
        })
      }
      if (req.method === 'POST' && req.path === '/v1/sandboxes/sbx_p1/recover') {
        seenRecover = req.json()
        return sendJson(res, 200, {
          sandbox: sandboxPayload({ provider: 'archil', region: 'aws-us-east-1', compute_generation: 3 }),
          routing: routingSummary(),
          volume_dirty: true,
        })
      }
      if (req.method === 'GET' && req.path === '/v1/providers') {
        return sendJson(res, 200, {
          window_s: 3600,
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
                max_cpu: 0,
                max_memory_mb: 0,
                max_timeout_s: 0,
                egress_none: true,
                host_isolated: true,
                volume_backends: ['local', 'archil'],
                out_of_vm_volume_backends: ['local', 'archil'],
              },
              regions: [],
              stats: [],
            },
          ],
        })
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })

    const sb = await client.sandboxes.create({
      mounts: [{ volumeId: 'vol_abc123', path: '/workspace', mode: 'rw_exclusive', subpath: 'repo' }],
      portability: { autoFailover: true, syncAfterExec: true, checkpointBeforeExec: false, maxFailovers: 3 },
    })
    expect(seenCreate).toEqual({
      mounts: [{ volume_id: 'vol_abc123', path: '/workspace', mode: 'rw_exclusive', subpath: 'repo' }],
      portability: {
        auto_failover: true,
        sync_after_exec: true,
        checkpoint_before_exec: false,
        max_failovers: 3,
      },
    })
    expect(sb.provider).toBe('e2b')
    expect(sb.computeGeneration).toBe(1)

    const info = await sb.getInfo()
    expect(info.mounts).toEqual([
      { volumeId: 'vol_abc123', path: '/workspace', mode: 'rw_exclusive', subpath: 'repo', leaseEpoch: 2 },
    ])
    expect(info.portability?.autoFailover).toBe(true)

    const mig = await sb.migrate({
      providers: ['daytona'],
      region: 'us-west',
      strategy: 'reliable',
      excludeCurrent: true,
      force: false,
    })
    expect(seenMigrate).toEqual({
      providers: ['daytona'],
      region: 'us-west',
      strategy: 'reliable',
      exclude_current: true,
      force: false,
    })
    expect(mig.previousProvider).toBe('e2b')
    expect(mig.computeGeneration).toBe(2)
    expect(sb.provider).toBe('daytona')
    expect(sb.region).toBe('us-west')
    expect(sb.computeGeneration).toBe(2)

    const rec = await sb.recover({ timeout: 120.2, restoreCheckpoint: 'chk_v1' })
    expect(seenRecover).toEqual({ timeout_s: 121, restore_checkpoint: 'chk_v1' })
    expect(rec.volumeDirty).toBe(true)
    expect(sb.provider).toBe('archil')
    expect(sb.computeGeneration).toBe(3)

    const prov = await client.providers.list()
    expect(prov.providers[0]?.capabilities.volumeBackends).toEqual(['local', 'archil'])
    expect(prov.providers[0]?.capabilities.outOfVmVolumeBackends).toEqual(['local', 'archil'])

    await expect(client.sandboxes.create({ mounts: [{ volumeId: '' }] })).rejects.toBeInstanceOf(InvalidArgumentError)
    await expect(client.sandboxes.create({ portability: { maxFailovers: 101 } })).rejects.toBeInstanceOf(
      InvalidArgumentError,
    )
  })

  it('handles idempotent exec, migrated/retry SSE events, output reset, callback errors, and recovery errors', async () => {
    let mode: 'replay' | 'boom' | 'lost' = 'replay'
    let seenIdempotent: boolean | undefined

    const srv = await startMockServer((req, res) => {
      if (req.path === '/v1/sandboxes') {
        return sendJson(res, 201, { ...sandboxPayload(), cold: false, routing: routingSummary() })
      }
      if (req.path === '/v1/sandboxes/sbx_p1/exec') {
        seenIdempotent = (req.json() as { idempotent?: boolean }).idempotent
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Request-Id': 'req_port' })
        if (mode === 'replay') {
          res.write(
            'event: migrated\ndata: {"previous_provider":"e2b","provider":"daytona","compute_generation":2}\n\n',
          )
          res.write('event: stdout\ndata: {"data":"partial-"}\n\n')
          res.write(
            'event: retry\ndata: {"reason":"compute_lost","previous_provider":"daytona","provider":"archil","compute_generation":3,"checkpoint_restored":true}\n\n',
          )
          res.write('event: stdout\ndata: {"data":"final"}\n\n')
          res.write(
            'event: exit\ndata: {"exit_code":0,"duration_ms":42,"provider":"archil","compute_generation":3,"recovered":true}\n\n',
          )
        } else if (mode === 'boom') {
          res.write(
            'event: migrated\ndata: {"previous_provider":"e2b","provider":"daytona","compute_generation":2}\n\n',
          )
        } else {
          res.write(
            'event: error\ndata: {"error":{"code":"compute_lost_recovered","message":"lost mid-exec","class":"provider_error","recovery":{"recovered":true,"provider":"archil","compute_generation":4,"volume_dirty":true,"partial_stdout":"half"}}}\n\n',
          )
        }
        res.end()
        return
      }
      res.writeHead(404).end()
    })
    servers.push(srv)

    const client = new Druido({ apiKey: 'drd_test', baseUrl: srv.baseUrl })
    const sb = await client.sandboxes.create()

    const migrated: ExecMigratedEvent[] = []
    const retries: ExecRetryEvent[] = []
    const res = await sb.exec('make build', {
      idempotent: true,
      onMigrated: (ev) => void migrated.push(ev),
      onRetry: (ev) => void retries.push(ev),
    })
    expect(seenIdempotent).toBe(true)
    expect(migrated).toEqual([{ previousProvider: 'e2b', provider: 'daytona', computeGeneration: 2 }])
    expect(retries).toEqual([
      {
        reason: 'compute_lost',
        previousProvider: 'daytona',
        provider: 'archil',
        computeGeneration: 3,
        checkpointRestored: true,
      },
    ])
    expect(res.stdout).toBe('final')
    expect(res.provider).toBe('archil')
    expect(res.computeGeneration).toBe(3)
    expect(res.recovered).toBe(true)
    expect(sb.provider).toBe('archil')
    expect(sb.computeGeneration).toBe(3)

    mode = 'boom'
    class CallbackBoom extends Error {}
    await expect(
      sb.exec('echo hi', {
        onMigrated: () => {
          throw new CallbackBoom('caller failed')
        },
      }),
    ).rejects.toBeInstanceOf(CallbackBoom)

    mode = 'lost'
    const lostErr = await sb.exec('echo hi', { onRetry: () => {} }).catch((e) => e)
    expect(lostErr).toBeInstanceOf(ComputeLostRecoveredError)
    expect((lostErr as ComputeLostRecoveredError).recovery).toEqual({
      recovered: true,
      provider: 'archil',
      computeGeneration: 4,
      volumeDirty: true,
      partialStdout: 'half',
    })
  })

  it('retries only idempotent volume GETs and never POST/PUT/DELETE', async () => {
    let getCalls = 0
    let writeCalls = 0
    const customFetch: typeof fetch = async (_input, init) => {
      if ((init?.method ?? 'GET') === 'GET') {
        getCalls++
        if (getCalls === 1) throw new TypeError('transient')
        return new Response(JSON.stringify(volumePayload()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      writeCalls++
      throw new TypeError('write failed')
    }

    const client = new Druido({ apiKey: 'drd_test', baseUrl: 'http://druido.local', retries: 2, fetch: customFetch })
    await client.volumes.get('vol_abc123')
    expect(getCalls).toBe(2)

    await expect(client.volumes.sync('vol_abc123')).rejects.toBeInstanceOf(APIConnectionError)
    await expect(client.volumes.writeFile('vol_abc123', 'a.txt', 'hi')).rejects.toBeInstanceOf(APIConnectionError)
    await expect(client.volumes.delete('vol_abc123')).rejects.toBeInstanceOf(APIConnectionError)
    expect(writeCalls).toBe(3)
  })
})
