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
  ApiCreateVolumeRequest,
  ApiEgress,
  ApiErrorClass,
  ApiErrorCode,
  ApiExecExitEvent,
  ApiExecMigratedEvent,
  ApiExecRequest,
  ApiExecResult,
  ApiExecRetryEvent,
  ApiLatencySummary,
  ApiMigrateSandboxRequest,
  ApiMigrateSandboxResponse,
  ApiMountMode,
  ApiMountRequest,
  ApiOpStats,
  ApiOpType,
  ApiPortabilityPolicy,
  ApiProviderInfo,
  ApiProviderOpStats,
  ApiRecoverSandboxRequest,
  ApiRecoverSandboxResponse,
  ApiRecoveryDetails,
  ApiRouteHealth,
  ApiRoutingSummary,
  ApiSandbox,
  ApiSandboxMount,
  ApiSandboxState,
  ApiSizeFit,
  ApiSizeSource,
  ApiSizing,
  ApiStatsReport,
  ApiStrategy,
  ApiStrategyStats,
  ApiTelemetryCounters,
  ApiVolume,
  ApiVolumeCheckpoint,
  ApiVolumeFileEntry,
  ApiVolumeState,
} from './api.js'
import type { RequestOptions } from './config.js'
import type { MigrateSandboxOptions, RecoverSandboxOptions } from './sandbox.js'
import type {
  BreakerState,
  CandidateSizing,
  Capabilities,
  ColdWarmOp,
  ColdWarmStats,
  CommandShell,
  CostStats,
  CredentialSource,
  EndReason,
  ErrorClass,
  ExecMigratedEvent,
  ExecResult,
  ExecRetryEvent,
  GroupByDimension,
  LatencySummary,
  MigrateSandboxResult,
  MountMode,
  MountRequest,
  NetworkEgress,
  OpStats,
  OpType,
  PortabilityPolicy,
  ProviderHealth,
  ProviderInfo,
  ProviderOpStats,
  RecoverSandboxResult,
  RecoveryDetails,
  RouteHealth,
  RoutingAttempt,
  RoutingCandidate,
  RoutingInfo,
  RoutingStrategy,
  RoutingSummary,
  SandboxInfo,
  SandboxMount,
  SandboxState,
  ServerErrorCode,
  SizeFit,
  SizeSource,
  Sizing,
  StatsReport,
  StrategyStats,
  TelemetryCounters,
  VolumeCheckpoint,
  VolumeFileEntry,
  VolumeInfo,
  VolumeState,
} from './types.js'
import type { CreateVolumeOptions } from './volumes.js'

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
  mounts: 'mounts'
  compute_generation: 'computeGeneration'
  failover_count: 'failoverCount'
  portability: 'portability'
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
  provider: 'provider'
  compute_generation: 'computeGeneration'
  recovered: 'recovered'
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
  volume_backends: 'volumeBackends'
  out_of_vm_volume_backends: 'outOfVmVolumeBackends'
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

type ApiPortabilityPolicyKeyMap = {
  auto_failover: 'autoFailover'
  sync_after_exec: 'syncAfterExec'
  checkpoint_before_exec: 'checkpointBeforeExec'
  max_failovers: 'maxFailovers'
}

type ApiRecoveryDetailsKeyMap = {
  recovered: 'recovered'
  provider: 'provider'
  compute_generation: 'computeGeneration'
  volume_dirty: 'volumeDirty'
  partial_stdout: 'partialStdout'
  partial_stderr: 'partialStderr'
}

type ApiMountRequestKeyMap = {
  volume_id: 'volumeId'
  path: 'path'
  mode: 'mode'
  subpath: 'subpath'
}

type ApiSandboxMountKeyMap = {
  volume_id: 'volumeId'
  path: 'path'
  mode: 'mode'
  subpath: 'subpath'
  lease_epoch: 'leaseEpoch'
}

type ApiVolumeKeyMap = {
  id: 'id'
  name: 'name'
  backend: 'backend'
  region: 'region'
  credential_source: 'credentialSource'
  state: 'state'
  lease_epoch: 'leaseEpoch'
  active_sandbox_id: 'activeSandboxId'
  dirty: 'dirty'
  last_synced_at: 'lastSyncedAt'
  last_checkpoint: 'lastCheckpoint'
  metadata: 'metadata'
  created_at: 'createdAt'
  updated_at: 'updatedAt'
}

type ApiCreateVolumeRequestKeyMap = {
  name: 'name'
  backend: 'backend'
  region: 'region'
  metadata: 'metadata'
  from_volume_id: 'fromVolumeId'
  from_checkpoint: 'fromCheckpoint'
}

type ApiVolumeCheckpointKeyMap = {
  id: 'id'
  volume_id: 'volumeId'
  name: 'name'
  created_at: 'createdAt'
}

type ApiVolumeFileEntryKeyMap = {
  path: 'path'
  is_dir: 'isDir'
  size: 'size'
  mod_time: 'modTime'
}

type ApiMigrateSandboxRequestKeyMap = {
  providers: 'providers'
  region: 'region'
  strategy: 'strategy'
  exclude_current: 'excludeCurrent'
  force: 'force'
}

type ApiMigrateSandboxResponseKeyMap = {
  sandbox: 'sandbox'
  routing: 'routing'
  previous_provider: 'previousProvider'
  compute_generation: 'computeGeneration'
}

type ApiRecoverSandboxRequestKeyMap = {
  providers: 'providers'
  region: 'region'
  strategy: 'strategy'
  timeout_s: 'timeout'
  restore_checkpoint: 'restoreCheckpoint'
}

type ApiRecoverSandboxResponseKeyMap = {
  sandbox: 'sandbox'
  routing: 'routing'
  volume_dirty: 'volumeDirty'
}

type ApiExecMigratedEventKeyMap = {
  previous_provider: 'previousProvider'
  provider: 'provider'
  compute_generation: 'computeGeneration'
}

type ApiExecRetryEventKeyMap = {
  reason: 'reason'
  previous_provider: 'previousProvider'
  provider: 'provider'
  compute_generation: 'computeGeneration'
  checkpoint_restored: 'checkpointRestored'
}

type ApiExecExitEventKeyMap = {
  exit_code: 'exitCode'
  duration_ms: 'durationMs'
  provider: 'provider'
  compute_generation: 'computeGeneration'
  recovered: 'recovered'
}

type AssertAllTrue<T extends readonly true[]> = T

export const specCheck: AssertAllTrue<
  [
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
    Equals<MountMode, ApiMountMode>,
    Equals<VolumeState, ApiVolumeState>,
    Equals<CredentialSource, NonNullable<ApiVolume['credential_source']>>,
    Equals<OpType, ApiOpType>,
    Equals<ColdWarmOp, ApiColdWarmStats['op']>,
    Equals<GroupByDimension, ApiStatsReport['group_by'][number]>,
    Equals<ProviderHealth, ApiProviderInfo['health']>,
    Equals<BreakerState, ApiRouteHealth['state']>,
    Equals<RoutingAttempt['errorClass'], ApiAttempt['error_class']>,
    // Schema key-coverage checks (OpenAPI ↔ SDK public interfaces)
    Equals<keyof ApiSandbox, keyof ApiSandboxKeyMap>,
    Equals<ApiSandboxKeyMap[keyof ApiSandboxKeyMap], keyof SandboxInfo>,
    Equals<keyof ApiPortabilityPolicy, keyof ApiPortabilityPolicyKeyMap>,
    Equals<ApiPortabilityPolicyKeyMap[keyof ApiPortabilityPolicyKeyMap], keyof PortabilityPolicy>,
    Equals<keyof ApiRecoveryDetails, keyof ApiRecoveryDetailsKeyMap>,
    Equals<ApiRecoveryDetailsKeyMap[keyof ApiRecoveryDetailsKeyMap], keyof RecoveryDetails>,
    Equals<keyof ApiMountRequest, keyof ApiMountRequestKeyMap>,
    Equals<ApiMountRequestKeyMap[keyof ApiMountRequestKeyMap], keyof MountRequest>,
    Equals<keyof ApiSandboxMount, keyof ApiSandboxMountKeyMap>,
    Equals<ApiSandboxMountKeyMap[keyof ApiSandboxMountKeyMap], keyof SandboxMount>,
    Equals<keyof ApiVolume, keyof ApiVolumeKeyMap>,
    Equals<ApiVolumeKeyMap[keyof ApiVolumeKeyMap], keyof VolumeInfo>,
    Equals<keyof ApiCreateVolumeRequest, keyof ApiCreateVolumeRequestKeyMap>,
    Equals<
      ApiCreateVolumeRequestKeyMap[keyof ApiCreateVolumeRequestKeyMap],
      Exclude<keyof CreateVolumeOptions, keyof RequestOptions>
    >,
    Equals<keyof ApiVolumeCheckpoint, keyof ApiVolumeCheckpointKeyMap>,
    Equals<ApiVolumeCheckpointKeyMap[keyof ApiVolumeCheckpointKeyMap], keyof VolumeCheckpoint>,
    Equals<keyof ApiVolumeFileEntry, keyof ApiVolumeFileEntryKeyMap>,
    Equals<ApiVolumeFileEntryKeyMap[keyof ApiVolumeFileEntryKeyMap], keyof VolumeFileEntry>,
    Equals<keyof ApiMigrateSandboxRequest, keyof ApiMigrateSandboxRequestKeyMap>,
    Equals<
      ApiMigrateSandboxRequestKeyMap[keyof ApiMigrateSandboxRequestKeyMap],
      Exclude<keyof MigrateSandboxOptions, keyof RequestOptions>
    >,
    Equals<keyof ApiMigrateSandboxResponse, keyof ApiMigrateSandboxResponseKeyMap>,
    Equals<ApiMigrateSandboxResponseKeyMap[keyof ApiMigrateSandboxResponseKeyMap], keyof MigrateSandboxResult>,
    Equals<keyof ApiRecoverSandboxRequest, keyof ApiRecoverSandboxRequestKeyMap>,
    Equals<
      ApiRecoverSandboxRequestKeyMap[keyof ApiRecoverSandboxRequestKeyMap],
      Exclude<keyof RecoverSandboxOptions, keyof RequestOptions>
    >,
    Equals<keyof ApiRecoverSandboxResponse, keyof ApiRecoverSandboxResponseKeyMap>,
    Equals<ApiRecoverSandboxResponseKeyMap[keyof ApiRecoverSandboxResponseKeyMap], keyof RecoverSandboxResult>,
    Equals<keyof ApiRoutingSummary, keyof ApiRoutingSummaryKeyMap>,
    Equals<ApiRoutingSummaryKeyMap[keyof ApiRoutingSummaryKeyMap], keyof RoutingSummary>,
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
    Equals<keyof ApiExecMigratedEvent, keyof ApiExecMigratedEventKeyMap>,
    Equals<ApiExecMigratedEventKeyMap[keyof ApiExecMigratedEventKeyMap], keyof ExecMigratedEvent>,
    Equals<keyof ApiExecRetryEvent, keyof ApiExecRetryEventKeyMap>,
    Equals<ApiExecRetryEventKeyMap[keyof ApiExecRetryEventKeyMap], keyof ExecRetryEvent>,
    Equals<keyof ApiExecExitEvent, keyof ApiExecExitEventKeyMap>,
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
  ]
> = [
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
