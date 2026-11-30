// Compile-time checks verifying every OpenAPI enum and object schema in
// spec/openapi.yaml matches the hand-written public types. Not imported at
// runtime; `pnpm typecheck` fails here if the spec drifts from the SDK.
import type {
  ApiAttempt,
  ApiCandidate,
  ApiCandidateSizing,
  ApiCapabilities,
  ApiColdWarmStats,
  ApiCostStats,
  ApiEgress,
  ApiErrorClass,
  ApiErrorCode,
  ApiExecRequest,
  ApiExecResult,
  ApiLatencySummary,
  ApiOpStats,
  ApiOpType,
  ApiProviderInfo,
  ApiProviderOpStats,
  ApiRouteHealth,
  ApiRoutingSummary,
  ApiSandbox,
  ApiSandboxState,
  ApiSizeFit,
  ApiSizeSource,
  ApiSizing,
  ApiStatsReport,
  ApiStrategy,
  ApiStrategyStats,
  ApiTelemetryCounters,
} from './api.js'
import type {
  BreakerState,
  CandidateSizing,
  Capabilities,
  ColdWarmOp,
  ColdWarmStats,
  CommandShell,
  CostStats,
  EndReason,
  ErrorClass,
  ExecResult,
  GroupByDimension,
  LatencySummary,
  NetworkEgress,
  OpStats,
  OpType,
  ProviderHealth,
  ProviderInfo,
  ProviderOpStats,
  RouteHealth,
  RoutingAttempt,
  RoutingCandidate,
  RoutingInfo,
  RoutingStrategy,
  SandboxInfo,
  SandboxState,
  ServerErrorCode,
  SizeFit,
  SizeSource,
  Sizing,
  StatsReport,
  StrategyStats,
  TelemetryCounters,
} from './types.js'

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

type ApiSandboxKeyMap = {
  id: 'id'
  provider: 'provider'
  region: 'region'
  template: 'template'
  state: 'state'
  cpu: 'cpu'
  memory_mb: 'memoryMb'
  timeout_s: 'timeoutS'
  metadata: 'metadata'
  workload_type: 'workloadType'
  strategy: 'strategy'
  routing_decision_id: 'routingDecisionId'
  created_at: 'createdAt'
  updated_at: 'updatedAt'
  expires_at: 'expiresAt'
  ended_at: 'endedAt'
  end_reason: 'endReason'
  est_cost_usd: 'estCostUsd'
  network: 'network'
  sizing: 'sizing'
}

type ApiRoutingSummaryKeyMap = {
  decision_id: 'decisionId'
  strategy: 'strategy'
  explored: 'explored'
  candidates: 'candidates'
  attempts: 'attempts'
  router_overhead_ms: 'routerOverheadMs'
}

type ApiCandidateKeyMap = {
  provider: 'provider'
  region: 'region'
  score: 'score'
  reason: 'reason'
  sizing: 'sizing'
}

type ApiAttemptKeyMap = {
  provider: 'provider'
  region: 'region'
  success: 'success'
  error_class: 'errorClass'
  error: 'error'
  latency_ms: 'latencyMs'
}

type ApiSizingKeyMap = {
  requested: 'requested'
  effective: 'effective'
  source: 'source'
  fits: 'fits'
}

type ApiCandidateSizingKeyMap = {
  effective: 'effective'
  source: 'source'
  fits: 'fits'
}

type ApiExecResultKeyMap = {
  stdout: 'stdout'
  stderr: 'stderr'
  exit_code: 'exitCode'
  duration_ms: 'durationMs'
  stdout_truncated: 'stdoutTruncated'
  stderr_truncated: 'stderrTruncated'
}

type ApiCapabilitiesKeyMap = {
  streaming_exec: 'streamingExec'
  exec_env: 'execEnv'
  exec_cwd: 'execCwd'
  exec_timeout: 'execTimeout'
  set_timeout: 'setTimeout'
  files: 'files'
  default_template: 'defaultTemplate'
  max_cpu: 'maxCpu'
  max_memory_mb: 'maxMemoryMb'
  max_timeout_s: 'maxTimeoutS'
  egress_none: 'egressNone'
  host_isolated: 'hostIsolated'
}

type ApiLatencySummaryKeyMap = {
  count: 'count'
  mean: 'mean'
  p50: 'p50'
  p95: 'p95'
  p99: 'p99'
}

type ApiProviderOpStatsKeyMap = {
  op: 'op'
  count: 'count'
  successes: 'successes'
  user_errors: 'userErrors'
  provider_failures: 'providerFailures'
  command_timeouts: 'commandTimeouts'
  success_rate: 'successRate'
  latency_ms: 'latencyMs'
  warm_latency_ms: 'warmLatencyMs'
  errors_by_class: 'errorsByClass'
}

type ApiRouteHealthKeyMap = {
  state: 'state'
  until: 'until'
  reason: 'reason'
}

type ApiTelemetryCountersKeyMap = {
  enqueued: 'enqueued'
  written: 'written'
  failed: 'failed'
  dropped: 'dropped'
  queued: 'queued'
}

type ApiProviderInfoKeyMap = {
  name: 'name'
  health: 'health'
  health_error: 'healthError'
  capabilities: 'capabilities'
  regions: 'regions'
  routing: 'routing'
  stats: 'stats'
  warnings: 'warnings'
}

type ApiOpStatsKeyMap = {
  provider: 'provider'
  region: 'region'
  workload_type: 'workloadType'
  label: 'label'
  op: 'op'
  count: 'count'
  successes: 'successes'
  user_errors: 'userErrors'
  provider_failures: 'providerFailures'
  command_timeouts: 'commandTimeouts'
  failure_rate: 'failureRate'
  latency_ms: 'latencyMs'
  provider_overhead_ms: 'providerOverheadMs'
  errors_by_class: 'errorsByClass'
  router_overhead_mean_ms: 'routerOverheadMeanMs'
}

type ApiCostStatsKeyMap = {
  provider: 'provider'
  region: 'region'
  workload_type: 'workloadType'
  label: 'label'
  sandboxes: 'sandboxes'
  total_cost_usd: 'totalCostUsd'
  successful_execs: 'successfulExecs'
  cost_per_successful_exec_usd: 'costPerSuccessfulExecUsd'
}

type ApiColdWarmStatsKeyMap = {
  provider: 'provider'
  region: 'region'
  workload_type: 'workloadType'
  label: 'label'
  op: 'op'
  cold: 'cold'
  count: 'count'
  latency_ms: 'latencyMs'
}

type ApiStrategyStatsKeyMap = {
  strategy: 'strategy'
  chosen: 'chosen'
  explored: 'explored'
  decisions: 'decisions'
  successes: 'successes'
  failovers: 'failovers'
  create_latency_ms: 'createLatencyMs'
  router_overhead_mean_ms: 'routerOverheadMeanMs'
  ended_sandboxes: 'endedSandboxes'
  total_cost_usd: 'totalCostUsd'
  successful_execs: 'successfulExecs'
  cost_per_successful_exec_usd: 'costPerSuccessfulExecUsd'
}

type ApiStatsReportKeyMap = {
  since: 'since'
  until: 'until'
  group_by: 'groupBy'
  operations: 'operations'
  cost: 'cost'
  cold_warm: 'coldWarm'
  strategies: 'strategies'
}

export const specCheck: [
  // Enum parity checks
  Equals<ErrorClass, ApiErrorClass>,
  Equals<ServerErrorCode, ApiErrorCode>,
  Equals<RoutingStrategy, ApiStrategy>,
  Equals<SandboxState, ApiSandboxState>,
  Equals<CommandShell, NonNullable<ApiExecRequest['shell']>>,
  Equals<SizeFit, ApiSizeFit>,
  Equals<SizeSource, ApiSizeSource>,
  Equals<EndReason, NonNullable<ApiSandbox['end_reason']>>,
  Equals<NetworkEgress, ApiEgress>,
  Equals<OpType, ApiOpType>,
  Equals<ColdWarmOp, ApiColdWarmStats['op']>,
  Equals<GroupByDimension, ApiStatsReport['group_by'][number]>,
  Equals<ProviderHealth, ApiProviderInfo['health']>,
  Equals<BreakerState, ApiRouteHealth['state']>,
  Equals<RoutingAttempt['errorClass'], ApiAttempt['error_class']>,
  // Schema key-coverage checks (OpenAPI ↔ SDK public interfaces)
  Equals<keyof ApiSandbox, keyof ApiSandboxKeyMap>,
  Equals<ApiSandboxKeyMap[keyof ApiSandboxKeyMap], keyof SandboxInfo>,
  Equals<keyof ApiRoutingSummary, keyof ApiRoutingSummaryKeyMap>,
  Equals<
    Exclude<keyof RoutingInfo, 'provider' | 'region' | 'cold' | 'sizing'>,
    ApiRoutingSummaryKeyMap[keyof ApiRoutingSummaryKeyMap]
  >,
  Equals<keyof ApiCandidate, keyof ApiCandidateKeyMap>,
  Equals<ApiCandidateKeyMap[keyof ApiCandidateKeyMap], keyof RoutingCandidate>,
  Equals<keyof ApiAttempt, keyof ApiAttemptKeyMap>,
  Equals<ApiAttemptKeyMap[keyof ApiAttemptKeyMap], keyof RoutingAttempt>,
  Equals<keyof ApiSizing, keyof ApiSizingKeyMap>,
  Equals<ApiSizingKeyMap[keyof ApiSizingKeyMap], keyof Sizing>,
  Equals<keyof ApiCandidateSizing, keyof ApiCandidateSizingKeyMap>,
  Equals<ApiCandidateSizingKeyMap[keyof ApiCandidateSizingKeyMap], keyof CandidateSizing>,
  Equals<keyof ApiExecResult, keyof ApiExecResultKeyMap>,
  Equals<ApiExecResultKeyMap[keyof ApiExecResultKeyMap], keyof ExecResult>,
  Equals<keyof ApiCapabilities, keyof ApiCapabilitiesKeyMap>,
  Equals<ApiCapabilitiesKeyMap[keyof ApiCapabilitiesKeyMap], keyof Capabilities>,
  Equals<keyof ApiLatencySummary, keyof ApiLatencySummaryKeyMap>,
  Equals<ApiLatencySummaryKeyMap[keyof ApiLatencySummaryKeyMap], keyof LatencySummary>,
  Equals<keyof ApiProviderOpStats, keyof ApiProviderOpStatsKeyMap>,
  Equals<ApiProviderOpStatsKeyMap[keyof ApiProviderOpStatsKeyMap], keyof ProviderOpStats>,
  Equals<keyof ApiRouteHealth, keyof ApiRouteHealthKeyMap>,
  Equals<ApiRouteHealthKeyMap[keyof ApiRouteHealthKeyMap], keyof RouteHealth>,
  Equals<keyof ApiTelemetryCounters, keyof ApiTelemetryCountersKeyMap>,
  Equals<ApiTelemetryCountersKeyMap[keyof ApiTelemetryCountersKeyMap], keyof TelemetryCounters>,
  Equals<keyof ApiProviderInfo, keyof ApiProviderInfoKeyMap>,
  Equals<ApiProviderInfoKeyMap[keyof ApiProviderInfoKeyMap], keyof ProviderInfo>,
  Equals<keyof ApiOpStats, keyof ApiOpStatsKeyMap>,
  Equals<ApiOpStatsKeyMap[keyof ApiOpStatsKeyMap], keyof OpStats>,
  Equals<keyof ApiCostStats, keyof ApiCostStatsKeyMap>,
  Equals<ApiCostStatsKeyMap[keyof ApiCostStatsKeyMap], keyof CostStats>,
  Equals<keyof ApiColdWarmStats, keyof ApiColdWarmStatsKeyMap>,
  Equals<ApiColdWarmStatsKeyMap[keyof ApiColdWarmStatsKeyMap], keyof ColdWarmStats>,
  Equals<keyof ApiStrategyStats, keyof ApiStrategyStatsKeyMap>,
  Equals<ApiStrategyStatsKeyMap[keyof ApiStrategyStatsKeyMap], keyof StrategyStats>,
  Equals<keyof ApiStatsReport, keyof ApiStatsReportKeyMap>,
  Equals<ApiStatsReportKeyMap[keyof ApiStatsReportKeyMap], keyof StatsReport>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
]
