import type {
  ApiCandidateSizing,
  ApiCapabilities,
  ApiCreateSandboxResponse,
  ApiExecResult,
  ApiLatencySummary,
  ApiListProvidersResponse,
  ApiProviderInfo,
  ApiProviderOpStats,
  ApiRouteHealth,
  ApiRoutingSummary,
  ApiSandbox,
  ApiSizing,
  ApiStatsReport,
  ApiTelemetryCounters,
} from './api.js'
import { InvalidArgumentError } from './errors.js'
import type {
  CandidateSizing,
  Capabilities,
  CommandShell,
  ExecResult,
  LatencySummary,
  NetworkEgress,
  ProviderInfo,
  ProviderOpStats,
  ProvidersResponse,
  RequestedSize,
  RouteHealth,
  RoutingAttempt,
  RoutingCandidate,
  RoutingInfo,
  RoutingOptions,
  SandboxInfo,
  Sizing,
  StatsReport,
  TelemetryCounters,
} from './types.js'

export const MAX_EXEC_TIMEOUT_S = 24 * 60 * 60
export const NO_LIMIT_EXEC_TIMEOUT_MS = MAX_EXEC_TIMEOUT_S * 1000
export const MAX_WINDOW_S = 31_622_400

const VALID_STRATEGIES = new Set(['priority', 'cheapest', 'fastest', 'reliable'])
const VALID_SIZE_FITS = new Set(['demote', 'strict', 'off'])
const VALID_EGRESS = new Set(['allow', 'none'])
const VALID_SHELLS = new Set(['sh', 'bash', 'auto'])

export function secondsToTimeoutS(timeout: number, name = 'timeout'): number {
  if (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout <= 0) {
    throw new InvalidArgumentError(`${name} must be a positive number of seconds`, { code: 'invalid_argument' })
  }
  return Math.ceil(timeout)
}

export function secondsToExecTimeoutMs(timeout: number, name = 'timeout'): number {
  if (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout < 0) {
    throw new InvalidArgumentError(`${name} must be a non-negative number of seconds`, { code: 'invalid_argument' })
  }
  if (timeout > MAX_EXEC_TIMEOUT_S) {
    throw new InvalidArgumentError(`${name} must be at most ${MAX_EXEC_TIMEOUT_S} seconds (24 hours)`, {
      code: 'invalid_argument',
    })
  }
  if (timeout === 0) return NO_LIMIT_EXEC_TIMEOUT_MS
  return Math.max(1, Math.ceil(timeout * 1000))
}

export function validateWindowS(window: number, name = 'window'): number {
  if (!Number.isInteger(window) || window < 1 || window > MAX_WINDOW_S) {
    throw new InvalidArgumentError(`${name} must be an integer between 1 and ${MAX_WINDOW_S} seconds`, {
      code: 'invalid_argument',
    })
  }
  return window
}

export function validateShell(shell: string): CommandShell {
  if (!VALID_SHELLS.has(shell)) {
    throw new InvalidArgumentError(`shell must be one of 'auto', 'sh', or 'bash', got ${JSON.stringify(shell)}`, {
      code: 'invalid_argument',
    })
  }
  return shell as CommandShell
}

export function validateRouting(routing: RoutingOptions | undefined): RoutingOptions | undefined {
  if (!routing) return undefined
  if (routing.strategy !== undefined && !VALID_STRATEGIES.has(routing.strategy)) {
    throw new InvalidArgumentError(
      `routing.strategy must be one of priority/cheapest/fastest/reliable, got ${JSON.stringify(routing.strategy)}`,
      { code: 'invalid_argument' },
    )
  }
  if (routing.sizeFit !== undefined && !VALID_SIZE_FITS.has(routing.sizeFit)) {
    throw new InvalidArgumentError(
      `routing.sizeFit must be one of demote/strict/off, got ${JSON.stringify(routing.sizeFit)}`,
      { code: 'invalid_argument' },
    )
  }
  return routing
}

export function validateEgress(egress: string | undefined): NetworkEgress | undefined {
  if (egress === undefined) return undefined
  if (!VALID_EGRESS.has(egress)) {
    throw new InvalidArgumentError(`network.egress must be 'allow' or 'none', got ${JSON.stringify(egress)}`, {
      code: 'invalid_argument',
    })
  }
  return egress as NetworkEgress
}

export function formatRfc3339(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value
}

export function toSizing(z: ApiSizing): Sizing {
  const requested: RequestedSize = {}
  if (z.requested?.cpu !== undefined) requested.cpu = z.requested.cpu
  if (z.requested?.memory_mb !== undefined) requested.memoryMb = z.requested.memory_mb
  return {
    requested,
    effective: { cpu: z.effective.cpu, memoryMb: z.effective.memory_mb },
    source: z.source,
    fits: z.fits,
  }
}

export function toCandidateSizing(z: ApiCandidateSizing): CandidateSizing {
  return {
    effective: { cpu: z.effective.cpu, memoryMb: z.effective.memory_mb },
    source: z.source,
    fits: z.fits,
  }
}

export function toSandboxInfo(sb: ApiSandbox): SandboxInfo {
  const info: SandboxInfo = {
    id: sb.id,
    provider: sb.provider,
    state: sb.state,
    template: sb.template,
    cpu: sb.cpu,
    memoryMb: sb.memory_mb,
    timeoutS: sb.timeout_s,
    workloadType: sb.workload_type,
    metadata: sb.metadata ?? {},
    strategy: sb.strategy,
    createdAt: new Date(sb.created_at),
    updatedAt: new Date(sb.updated_at),
    expiresAt: new Date(sb.expires_at),
    network: { egress: sb.network?.egress ?? 'allow' },
  }
  if (sb.region) info.region = sb.region
  if (sb.routing_decision_id) info.routingDecisionId = sb.routing_decision_id
  if (sb.ended_at) info.endedAt = new Date(sb.ended_at)
  if (sb.end_reason) info.endReason = sb.end_reason
  if (sb.est_cost_usd !== undefined) info.estCostUsd = sb.est_cost_usd
  if (sb.sizing) info.sizing = toSizing(sb.sizing)
  return info
}

export function toRoutingInfo(r: ApiRoutingSummary, sb: ApiCreateSandboxResponse): RoutingInfo {
  const info: RoutingInfo = {
    decisionId: r.decision_id,
    strategy: r.strategy,
    provider: sb.provider,
    explored: r.explored,
    candidates: (r.candidates ?? []).map((c) => {
      const out: RoutingCandidate = { provider: c.provider, score: c.score }
      if (c.region) out.region = c.region
      if (c.reason) out.reason = c.reason
      if (c.sizing) out.sizing = toCandidateSizing(c.sizing)
      return out
    }),
    attempts: (r.attempts ?? []).map((a) => {
      const out: RoutingAttempt = { provider: a.provider, success: a.success, latencyMs: a.latency_ms }
      if (a.region) out.region = a.region
      if (a.error_class) out.errorClass = a.error_class
      if (a.error) out.error = a.error
      return out
    }),
    routerOverheadMs: r.router_overhead_ms,
    cold: sb.cold,
  }
  if (sb.region) info.region = sb.region
  if (sb.sizing) info.sizing = toSizing(sb.sizing)
  return info
}

export function toExecResult(r: ApiExecResult): ExecResult {
  return {
    stdout: r.stdout,
    stderr: r.stderr,
    exitCode: r.exit_code,
    durationMs: r.duration_ms,
    stdoutTruncated: Boolean(r.stdout_truncated),
    stderrTruncated: Boolean(r.stderr_truncated),
  }
}

export function toLatencySummary(l: ApiLatencySummary): LatencySummary {
  return {
    count: l.count,
    mean: l.mean,
    p50: l.p50,
    p95: l.p95,
    p99: l.p99,
  }
}

export function toCapabilities(c: ApiCapabilities): Capabilities {
  const out: Capabilities = {
    streamingExec: c.streaming_exec,
    execEnv: c.exec_env,
    execCwd: c.exec_cwd,
    execTimeout: c.exec_timeout,
    setTimeout: c.set_timeout,
    files: c.files,
    maxCpu: c.max_cpu,
    maxMemoryMb: c.max_memory_mb,
    maxTimeoutS: c.max_timeout_s,
    egressNone: c.egress_none,
    hostIsolated: c.host_isolated,
  }
  if (c.default_template) out.defaultTemplate = c.default_template
  return out
}

function toRouteHealth(r: ApiRouteHealth): RouteHealth {
  const out: RouteHealth = { state: r.state }
  if (r.until) out.until = new Date(r.until)
  if (r.reason) out.reason = r.reason
  return out
}

function toTelemetryCounters(t: ApiTelemetryCounters): TelemetryCounters {
  return {
    enqueued: t.enqueued,
    written: t.written,
    failed: t.failed,
    dropped: t.dropped,
    queued: t.queued,
  }
}

function toProviderOpStats(s: ApiProviderOpStats): ProviderOpStats {
  return {
    op: s.op,
    count: s.count,
    successes: s.successes,
    userErrors: s.user_errors,
    providerFailures: s.provider_failures,
    commandTimeouts: s.command_timeouts,
    successRate: s.success_rate,
    latencyMs: toLatencySummary(s.latency_ms),
    warmLatencyMs: toLatencySummary(s.warm_latency_ms),
    errorsByClass: { ...s.errors_by_class },
  }
}

function toProviderInfo(p: ApiProviderInfo): ProviderInfo {
  const out: ProviderInfo = {
    name: p.name,
    health: p.health,
    capabilities: toCapabilities(p.capabilities),
    regions: [...(p.regions ?? [])],
    stats: (p.stats ?? []).map(toProviderOpStats),
    warnings: [...(p.warnings ?? [])],
  }
  if (p.health_error) out.healthError = p.health_error
  if (p.routing) out.routing = toRouteHealth(p.routing)
  return out
}

export function toProvidersResponse(r: ApiListProvidersResponse): ProvidersResponse {
  const out: ProvidersResponse = {
    windowS: r.window_s,
    providers: (r.providers ?? []).map(toProviderInfo),
  }
  if (r.telemetry) out.telemetry = toTelemetryCounters(r.telemetry)
  return out
}

export function toStatsReport(r: ApiStatsReport): StatsReport {
  return {
    since: new Date(r.since),
    until: new Date(r.until),
    groupBy: [...(r.group_by ?? [])],
    operations: (r.operations ?? []).map((o) => ({
      provider: o.provider,
      region: o.region,
      workloadType: o.workload_type,
      label: o.label,
      op: o.op,
      count: o.count,
      successes: o.successes,
      userErrors: o.user_errors,
      providerFailures: o.provider_failures,
      commandTimeouts: o.command_timeouts,
      failureRate: o.failure_rate,
      latencyMs: toLatencySummary(o.latency_ms),
      providerOverheadMs: toLatencySummary(o.provider_overhead_ms),
      errorsByClass: { ...o.errors_by_class },
      routerOverheadMeanMs: o.router_overhead_mean_ms,
    })),
    cost: (r.cost ?? []).map((c) => ({
      provider: c.provider,
      region: c.region,
      workloadType: c.workload_type,
      label: c.label,
      sandboxes: c.sandboxes,
      totalCostUsd: c.total_cost_usd,
      successfulExecs: c.successful_execs,
      costPerSuccessfulExecUsd: c.cost_per_successful_exec_usd,
    })),
    coldWarm: (r.cold_warm ?? []).map((cw) => ({
      provider: cw.provider,
      region: cw.region,
      workloadType: cw.workload_type,
      label: cw.label,
      op: cw.op,
      cold: cw.cold,
      count: cw.count,
      latencyMs: toLatencySummary(cw.latency_ms),
    })),
    strategies: (r.strategies ?? []).map((s) => ({
      strategy: s.strategy,
      chosen: s.chosen,
      explored: s.explored,
      decisions: s.decisions,
      successes: s.successes,
      failovers: s.failovers,
      createLatencyMs: toLatencySummary(s.create_latency_ms),
      routerOverheadMeanMs: s.router_overhead_mean_ms,
      endedSandboxes: s.ended_sandboxes,
      totalCostUsd: s.total_cost_usd,
      successfulExecs: s.successful_execs,
      costPerSuccessfulExecUsd: s.cost_per_successful_exec_usd,
    })),
  }
}
