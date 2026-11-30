// Integration test setup for running @druido/sdk against a real Druido server.
//
// Usage:
//   1. Against an already running server:
//        DRUIDO_TEST_BASE_URL=http://127.0.0.1:8080 DRUIDO_TEST_API_KEY=drd_... pnpm test:integration
//   2. Against a local control-plane checkout:
//        DRUIDO_SERVER_REPO=/path/to/druido pnpm test:integration
//      Set DRUIDO_TEST_PROVIDER=docker to test against Docker containers (default: fake).
import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  export interface ProvidedContext {
    druido: { baseUrl: string; apiKey: string; provider: string } | { skip: string }
  }
}

const API_KEY = 'drd_ts_sdk_integration_test'
const PROVIDER = process.env.DRUIDO_TEST_PROVIDER || 'fake'
const PASSTHROUGH = /^(DOCKER_|E2B_|DAYTONA_|DRUIDO_DOCKER_|DRUIDO_E2B_)/

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer()
    s.once('error', fail)
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address()
      s.close(() => (addr && typeof addr === 'object' ? ok(addr.port) : fail(new Error('no port'))))
    })
  })
}

async function waitHealthy(url: string, child: ChildProcess, logs: () => string): Promise<void> {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`druido exited with ${child.exitCode}:\n${logs()}`)
    try {
      const r = await fetch(`${url}/healthz`)
      if (r.ok) return
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`druido did not become healthy at ${url}:\n${logs()}`)
}

export default async function setup(project: TestProject) {
  if (process.env.DRUIDO_TEST_BASE_URL) {
    project.provide('druido', {
      baseUrl: process.env.DRUIDO_TEST_BASE_URL.replace(/\/+$/, ''),
      apiKey: process.env.DRUIDO_TEST_API_KEY ?? API_KEY,
      provider: PROVIDER,
    })
    return
  }

  const serverRepo = process.env.DRUIDO_SERVER_REPO
  if (!serverRepo) {
    project.provide('druido', {
      skip: 'set DRUIDO_TEST_BASE_URL (+ DRUIDO_TEST_API_KEY) or DRUIDO_SERVER_REPO to run integration tests',
    })
    return
  }

  const dir = await mkdtemp(join(tmpdir(), 'druido-ts-it-'))
  const bin = join(dir, 'druido')
  try {
    await promisify(execFile)('go', ['build', '-o', bin, './cmd/druido'], { cwd: serverRepo, timeout: 170_000 })
  } catch (err) {
    await rm(dir, { recursive: true, force: true })
    const e = err as NodeJS.ErrnoException & { stderr?: string }
    if (e.code === 'ENOENT') {
      project.provide('druido', { skip: 'go toolchain not found' })
      return
    }
    throw new Error(`go build ./cmd/druido failed:\n${e.stderr ?? e.message}`)
  }

  const port = await freePort()
  const baseUrl = `http://127.0.0.1:${port}`
  let output = ''
  const child = spawn(bin, ['serve'], {
    cwd: serverRepo,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) => PASSTHROUGH.test(k))),
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      DRUIDO_DEV_API_KEY: API_KEY,
      DRUIDO_ADDR: `127.0.0.1:${port}`,
      DRUIDO_STORE: 'memory',
      DRUIDO_PROVIDERS: PROVIDER,
      DRUIDO_LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const collect = (b: Buffer) => {
    output = (output + b.toString()).slice(-20_000)
  }
  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)

  try {
    await waitHealthy(baseUrl, child, () => output)
  } catch (err) {
    child.kill('SIGKILL')
    await rm(dir, { recursive: true, force: true })
    throw err
  }

  project.provide('druido', { baseUrl, apiKey: API_KEY, provider: PROVIDER })

  return async () => {
    if (child.exitCode === null) {
      const exited = new Promise((r) => child.once('exit', r))
      child.kill('SIGTERM')
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5_000))])
      if (child.exitCode === null) child.kill('SIGKILL')
    }
    await rm(dir, { recursive: true, force: true })
  }
}
