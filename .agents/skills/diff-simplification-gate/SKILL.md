---
name: diff-simplification-gate
description: >-
  Runs a command-backed simplification and code-hygiene audit over a git diff
  before committing multi-file changes (5+ files or new resources/modules) or
  when explicitly asked to simplify existing PRs/milestones.
---

# Diff Simplification Gate (`@druido/sdk`)

Use this runbook to catch dead options, unnecessary public exports,
double-validation loops, and cross-file boilerplate before committing—without
drifting behavior, error codes, security invariants, or `spec/openapi.yaml`
parity.

## Steps

1. **Scope the diff against the base branch or commit:**
   ```sh
   git diff --stat <base>
   git status --short
   ```
   Group changed files by layer (`spec/`, `src/generated/`, `src/` core types &
   errors, `src/` resources, `test/unit/`, `examples/`, `README.md`).

2. **Sweep for zero-caller options and unnecessary exports:**
   Inspect newly added exports in `src/` and verify each has a concrete caller
   or belongs to the public API in `src/index.ts`:
   ```sh
   git diff -U0 <base> -- 'src/*.ts' ':!src/generated/*' \
     | rg '^\+export (function|const|class|interface|type) [A-Za-z0-9_]+'
   ```
   For each candidate symbol, run:
   ```sh
   rg -n '<Symbol>' src/ test/ examples/
   ```
   - Zero callers outside declaration/tests → delete unused options or helpers.
   - Internal-only helper exported from `src/index.ts` → remove from `src/index.ts`.
   - One-line alias forwarding straight to another function → inline and update callers.

3. **Sweep horizontally across sibling files for 3x+ repetition:**
   Compare parallel resources (`src/sandboxes.ts`, `src/volumes.ts`,
   `src/sandbox.ts`, `src/files.ts`, `src/providers.ts`, `src/stats.ts`):
   ```sh
   rg -n 'validateLimit|checkPath|toBytes|encodeURIComponent|secondsToTimeoutS' src/
   ```
   Look specifically for:
   - Duplicated validation (`limit` bounds, path checks, routing/mount checks)
     that should live in `src/parse.ts` or `src/files.ts`.
   - Repeated request-building or wire-to-domain mapping boilerplate (reuse
     helpers like `toRoutingSummary`, `routingToWire`, `toVolumeInfo`).
   - Repeated `try/catch` `missingOk` delete logic or SSE JSON parsing helpers.

4. **Sweep for double-validation and dead branches:**
   Review functions added or edited in `git diff <base>`:
   - Remove redundant re-checks when a helper already validates or no-ops on empty input.
   - Ensure `src/generated/openapi.ts` was not hand-edited (only via `pnpm generate`).
   - Confirm `package.json` still has zero runtime `dependencies`.

5. **Check comment discipline:**
   Scan added comments in `git diff <base> -- 'src/*.ts' ':!src/generated/*'`:
   - Keep only Decision Records (non-obvious *why*, invariants, fail-closed rules,
     wire quirks) and concise public JSDoc documenting units/defaults/guarantees.
   - Remove tautologies, section banners, excuse comments, and PR/migration archaeology.

6. **Verify zero behavior drift and net simplification:**
   ```sh
   pnpm check
   git diff --stat <base>
   ```
   Confirm Biome lint, `tsc --noEmit` (including `src/spec-check.ts` and
   `examples/quickstart.ts`), unit tests, `tsup` build, and `publint` all pass.
