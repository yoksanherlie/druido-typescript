# `@druido/sdk` (TypeScript SDK) — Agent Guide

Zero-runtime-dependency TypeScript SDK for the Druido HTTP v1 API (`spec/openapi.yaml`), providing a clean client-first API (`Druido`) symmetric with the Python SDK (`druido`), with dual ESM/CJS output (`tsup`).

## Package Structure

- `spec/openapi.yaml` — Synced snapshot of the public Druido OpenAPI 3.1 contract.
- `src/generated/openapi.ts` — Auto-generated from `spec/openapi.yaml` via `pnpm generate`. **Never edit by hand.**
- `src/api.ts` — Internal wire type aliases over `src/generated/openapi.ts` (not exported publicly).
- `src/spec-check.ts` — Compile-time `Equals<A, B>` assertions keeping every public union and interface in lockstep with `spec/openapi.yaml`.
- `src/client.ts`, `src/sandboxes.ts`, `src/sandbox.ts`, `src/files.ts`, `src/providers.ts`, `src/stats.ts` — Public `Druido` client and resources.
- `src/http.ts`, `src/sse.ts`, `src/config.ts`, `src/errors.ts`, `src/parse.ts`, `src/types.ts` — Transport, WHATWG SSE parser, env/config resolution, typed error hierarchy, validation/parsing.
- `test/unit/` — Fast loopback mock-server unit tests.
- `test/integration/` — End-to-end tests targeting `DRUIDO_TEST_BASE_URL` + `DRUIDO_TEST_API_KEY`.

## Verification Commands

```sh
pnpm generate   # regenerate src/generated/openapi.ts from spec/openapi.yaml
pnpm check      # biome lint + tsc --noEmit + unit tests + tsup build + publint
pnpm lint       # biome check .
pnpm format     # biome check --write .
pnpm test:unit  # fast unit tests only
```

## Non-Obvious Invariants

- **Zero runtime dependencies:** Do not add packages to `dependencies` in `package.json`. Use Web/Node 18+ standard APIs (`fetch`, `ReadableStream`, `TextDecoder`, `AbortController`, `URLSearchParams`).
- **Plain `timeout` in seconds everywhere:** Sandbox lifetimes (`create`, `connect`, `setTimeout`), `exec` timeouts, `providers.list({ window })`, and HTTP timeouts (`requestTimeout`, `createTimeout`) are all expressed in seconds in public signatures and converted to `timeout_s` / `timeout_ms` / `window_s` on the wire.
- **Keep `src/spec-check.ts` authoritative:** Whenever `spec/openapi.yaml` is updated, run `pnpm generate`, update public types/mappers/error codes, and ensure `tsc --noEmit` passes.
- **Error mapping (`src/errors.ts`):**
  - Every error thrown by the SDK must inherit from `DruidoError` (except caller-triggered `AbortError`).
  - Use `Map` (not plain objects) for wire-code lookups so prototype keys like `toString` cannot collide.
  - `CommandExitError` implements `ExecResult` and exposes `.result` — any new field on `ExecResult` must also be copied onto `CommandExitError`.
- **Fail-closed network egress (`src/sandboxes.ts`):** When `network: { egress: 'none' }` is requested, `sandboxes.create()` must verify the server echoed `network.egress === 'none'`, otherwise delete the sandbox best-effort and throw `DruidoError` (`code: 'unsupported'`).
- **Retry safety (`src/http.ts`):** Only idempotent `GET` reads may set `retry: true`. Never retry `POST`, `PUT`, or `DELETE`, and never retry HTTP 4xx/5xx responses.
- **`sb.exec()` defaults:** Default `check: false` returns `ExecResult` even for non-zero exit codes; `check: true` throws `CommandExitError`. User errors thrown inside `onStdout` / `onStderr` callbacks must propagate unwrapped.
- **Keep `examples/` typechecked:** `tsconfig.json` includes `examples/quickstart.ts` — keep it compiling whenever public signatures change.
