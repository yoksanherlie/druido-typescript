# @druido/sdk

Official TypeScript SDK for **Druido** — one API for code-execution sandboxes routed across Docker, E2B, Daytona, and more.

- Clean client-first API (`new Druido()`) symmetric with the Python SDK (`druido`)
- Full HTTP v1 API coverage: sandboxes, command execution (collected + SSE streaming), files (text, bytes, stream), provider health/capabilities, and analytics stats
- Zero runtime dependencies (Node 18+ and standard Web `fetch` / `ReadableStream` / `AbortController`)
- Dual ESM + CommonJS output with TypeScript declarations

## Install

```sh
npm install @druido/sdk
# or: pnpm add @druido/sdk / yarn add @druido/sdk / bun add @druido/sdk
```

## Quickstart

```sh
export DRUIDO_API_KEY=drd_...
export DRUIDO_BASE_URL=http://127.0.0.1:8080   # default
```

```ts
import { Druido } from '@druido/sdk'

const client = new Druido({
  defaultRouting: { strategy: 'cheapest' },
})

await using sb = await client.sandboxes.create({
  template: 'base',
  cpu: 2,
  memoryMb: 1024,
  timeout: 300, // seconds
  env: { PYTHONUNBUFFERED: '1' },
  metadata: { job: 'eval-42' },
  workloadType: 'python-eval',
  network: { egress: 'none' },
})
console.log(sb.id, 'running on', sb.provider)

await sb.files.write('/tmp/main.py', 'print(42)\n')
const text = await sb.files.readText('/tmp/main.py')

const res = await sb.exec('python3 /tmp/main.py', {
  timeout: 30, // seconds; 0 = no limit (up to 24h)
  onStdout: (chunk) => process.stdout.write(chunk),
})
console.log('exit:', res.exitCode)
```

*(If your runtime doesn't use `await using`, call `await sb.delete()` in a `finally` block.)*

## Configuration

| Option | Environment | Default |
| --- | --- | --- |
| `apiKey` | `DRUIDO_API_KEY` | none (required) |
| `baseUrl` | `DRUIDO_BASE_URL` | `http://127.0.0.1:8080` |
| `requestTimeout` | — | `60` seconds (`0` disables) |
| `createTimeout` | — | `300` seconds (`0` disables) |
| `retries` | — | `2` (idempotent `GET` network errors only) |
| `headers` | — | `{}` |
| `defaultRouting` | — | `undefined` |
| `defaultWorkloadType` | — | `undefined` |
| `fetch` | — | global `fetch` |

All timeouts across the SDK are in **seconds**.

## API Overview

### Sandboxes

```ts
const sb = await client.sandboxes.create({
  template: 'base',
  timeout: 300,
  mounts: [{ volumeId: vol.id, path: '/workspace', mode: 'rw_exclusive' }],
  portability: { autoFailover: true, syncAfterExec: true, checkpointBeforeExec: false, maxFailovers: 3 },
})
const attached = await client.sandboxes.connect(sb.id, { timeout: 600 }) // rejects ended; extends only if longer
const info = await client.sandboxes.get(sb.id)                           // works for running, stopped, and ended
const items = await client.sandboxes.list({ state: 'running', provider: 'docker', limit: 100 })
await client.sandboxes.setTimeout(sb.id, 600)
const migrated = await sb.migrate({ excludeCurrent: true })
const recovered = await sb.recover({ timeout: 600, restoreCheckpoint: 'pre-run' })
await client.sandboxes.delete(sb.id, { missingOk: true })
```

### Volumes (`client.volumes`)

```ts
const vol = await client.volumes.create({ name: 'workspace', backend: 'archil', region: 'aws-us-east-1' })
const vols = await client.volumes.list({ backend: 'archil', state: 'ready', limit: 50 })
const details = await client.volumes.get(vol.id)
await client.volumes.sync(vol.id)

const chk = await client.volumes.createCheckpoint(vol.id, 'v1')
const chks = await client.volumes.listCheckpoints(vol.id)
const branch = await client.volumes.create({ fromVolumeId: vol.id, fromCheckpoint: chk.name })

await client.volumes.writeFile(vol.id, 'app/state.txt', 'hello')
const bytes = await client.volumes.readFile(vol.id, 'app/state.txt')
const entries = await client.volumes.listFiles(vol.id, 'app')

await client.volumes.delete(vol.id, { force: false })
```

### Commands (`sb.exec`)

- Runs under `shell: 'auto'` by default (login `bash -l -c` where installed, POSIX `sh -c` fallback on minimal images like Alpine); pass `shell: 'sh'` or `shell: 'bash'` to force one.
- **Returns `ExecResult` directly even on non-zero exit codes** (`check: false` default). Pass `check: true` to throw `CommandExitError` (carrying `result`, `exitCode`, `stdout`, `stderr`, `durationMs`, `stdoutTruncated`, `stderrTruncated`, `provider`, `computeGeneration`, `recovered`).
- Pass `idempotent: true` to allow rollback to a pre-exec checkpoint and transparent replay if compute dies mid-exec.
- Pass `onStdout`, `onStderr`, `onMigrated`, or `onRetry` to switch to Server-Sent Events streaming (`Accept: text/event-stream`). Callbacks are awaited in order and user errors thrown inside callbacks propagate unwrapped.

### Files (`sb.files`)

```ts
await sb.files.write('/tmp/data.json', JSON.stringify({ ok: true }))
await sb.files.write('/tmp/blob.bin', new Uint8Array([0, 1, 2]))
const text = await sb.files.readText('/tmp/data.json')
const bytes = await sb.files.readBytes('/tmp/blob.bin')
const stream = await sb.files.readStream('/tmp/large.bin')
```

### Providers & Stats

```ts
const providers = await client.providers.list({ window: 3600 })
const stats = await client.stats.get({ groupBy: ['provider', 'workload_type', 'label'] })
const overall = await client.stats.get({ groupBy: [] }) // single overall group
const health = await client.health()
```

## Error Hierarchy

Every error thrown by the SDK inherits from `DruidoError` (except caller-triggered `AbortError` from `AbortSignal`) and carries `code`, `errorClass`, `statusCode`, and `requestId`:

- `AuthenticationError` (`unauthorized` / 401)
- `InvalidArgumentError` (`invalid_argument`, `unsupported`, `template_unavailable` / 400, 413)
- `NotFoundError` (404)
  - `SandboxNotFoundError` (`sandbox_not_found`)
  - `SandboxFileNotFoundError` (`not_found`)
  - `VolumeNotFoundError` (`volume_not_found`)
- `ConflictError` (`conflict` / 409)
  - `VolumeAttachedError` (`volume_attached`)
  - `VolumeDirtyError` (`volume_dirty`)
  - `ComputeLostRecoveredError` (`compute_lost_recovered`, carries parsed `recovery` details)
- `DruidoTimeoutError` (`timeout`, `request_timeout` / 504)
  - `CommandTimeoutError` (`command_timeout` — command exceeded its `timeout`)
- `ProviderError` (`provider_error` / 502)
  - `MountFailedError` (`mount_failed`)
- `NoCandidatesError` (`no_candidates` / 503)
- `CommandExitError` (`exit_code` — thrown when `sb.exec(..., { check: true })` exits non-zero)
- `APIConnectionError` (`network_error`)
- `StreamError` (`stream_error`)

## Safety & Transport Semantics

- **Fail-closed egress:** When `network: { egress: 'none' }` is requested, `sandboxes.create()` verifies the server echoed `network.egress === 'none'`; otherwise it deletes the sandbox and throws `DruidoError` (`code: 'unsupported'`).
- **Retry safety:** Only idempotent `GET` requests (`health`, `sandboxes.get`, `sandboxes.list`, `files.read*`, `volumes.get`, `volumes.list`, `volumes.listCheckpoints`, `volumes.readFile`, `volumes.listFiles`, `providers.list`, `stats.get`) retry on transport-level network errors. Creates, execs, file writes, timeout updates, syncs, checkpoints, migrations, recoveries, and deletes are never retried.

## Development

```sh
pnpm install
pnpm generate     # regenerate src/generated/openapi.ts from spec/openapi.yaml
pnpm check        # biome lint + tsc --noEmit (incl. spec-check.ts) + unit tests + build + publint
```

To run integration tests against a running Druido server:

```sh
DRUIDO_TEST_BASE_URL=http://127.0.0.1:8080 DRUIDO_TEST_API_KEY=drd_... pnpm test:integration
```
