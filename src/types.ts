export type ErrorClass = 'provider_error' | 'timeout' | 'router_error' | 'user_error'

export type ServerErrorCode =
  | 'not_found'
  | 'sandbox_not_found'
  | 'invalid_argument'
  | 'unauthorized'
  | 'conflict'
  | 'unsupported'
  | 'timeout'
  | 'command_timeout'
  | 'template_unavailable'
  | 'provider_error'
  | 'no_candidates'
  | 'volume_not_found'
  | 'volume_attached'
  | 'volume_dirty'
  | 'compute_lost_recovered'
  | 'mount_failed'
  | 'internal'
  | 'canceled'

export type ErrorCode = ServerErrorCode | 'request_timeout' | 'network_error' | 'stream_error' | 'exit_code'

export type RoutingStrategy = 'priority' | 'cheapest' | 'fastest' | 'reliable'
export type SandboxState = 'running' | 'stopped' | 'ended'
export type SizeFit = 'demote' | 'strict' | 'off'
export type SizeSource = 'request' | 'provider' | 'config' | 'assumed'
export type NetworkEgress = 'allow' | 'none'
export type EndReason = 'deleted' | 'expired' | 'unreachable' | 'lost' | 'migrated'
export type CommandShell = 'sh' | 'bash' | 'auto'
export type MountMode = 'rw_exclusive' | 'ro' | 'rw_shared'
export type VolumeState = 'creating' | 'ready' | 'deleting' | 'deleted'
export type CredentialSource = 'managed' | 'byok'
export type OpType =
  | 'create'
  | 'exec'
  | 'read_file'
  | 'write_file'
  | 'set_timeout'
  | 'status'
  | 'destroy'
  | 'volume_create'
  | 'volume_delete'
  | 'volume_mount'
  | 'volume_sync'
  | 'sandbox_migrate'
  | 'sandbox_failover'
export type ColdWarmOp = 'create' | 'exec'
export type GroupByDimension = 'provider' | 'region' | 'workload_type' | 'label'
export type ProviderHealth = 'ok' | 'error' | 'unknown'
export type BreakerState = 'closed' | 'open' | 'half_open'

export const DEFAULT_COMMAND_SHELL: CommandShell = 'auto'
export const DEFAULT_COMMAND_TIMEOUT = 60

export interface RoutingOptions {
  strategy?: RoutingStrategy
  providers?: string[]
  region?: string
  sizeFit?: SizeFit
}

export interface NetworkOptions {
  egress?: NetworkEgress
}

export interface PortabilityPolicy {
  autoFailover?: boolean
  syncAfterExec?: boolean
  checkpointBeforeExec?: boolean
  maxFailovers?: number
}

export interface MountRequest {
  volumeId: string
  path?: string
  mode?: MountMode
  subpath?: string
}

export interface SandboxMount {
  volumeId: string
  path: string
  mode: MountMode
  subpath?: string
  leaseEpoch: number
}

export interface RecoveryDetails {
  recovered: boolean
  provider: string
  computeGeneration: number
  volumeDirty: boolean
  partialStdout?: string
  partialStderr?: string
}

export interface VolumeInfo {
  id: string
  name?: string
  backend: string
  region?: string
  credentialSource?: CredentialSource
  state: VolumeState
  leaseEpoch: number
  activeSandboxId?: string
  dirty: boolean
  lastSyncedAt?: Date
  lastCheckpoint?: string
  metadata?: Record<string, string>
  createdAt: Date
  updatedAt: Date
}

export interface VolumeCheckpoint {
  id: string
  volumeId: string
  name: string
  createdAt: Date
}

export interface VolumeFileEntry {
  path: string
  isDir: boolean
  size: number
  modTime?: Date
}

export interface Size {
  cpu: number
  memoryMb: number
}

export interface RequestedSize {
  cpu?: number
  memoryMb?: number
}

export interface Sizing {
  requested: RequestedSize
  effective: Size
  source: SizeSource
  fits: boolean
}

export interface CandidateSizing {
  effective: Size
  source: SizeSource
  fits: boolean
}

export interface SandboxNetwork {
  egress: NetworkEgress
}

export interface SandboxInfo {
  id: string
  provider: string
  state: SandboxState
  template: string
  cpu: number
  memoryMb: number
  timeoutS: number
  workloadType: string
  metadata: Record<string, string>
  strategy: RoutingStrategy
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
  network: SandboxNetwork
  region?: string
  routingDecisionId?: string
  endedAt?: Date
  endReason?: EndReason
  estCostUsd?: number
  sizing?: Sizing
  mounts?: SandboxMount[]
  computeGeneration?: number
  failoverCount?: number
  portability?: PortabilityPolicy
}

export interface RoutingCandidate {
  provider: string
  score: number
  region?: string
  reason?: string
  sizing?: CandidateSizing
}

export interface RoutingAttempt {
  provider: string
  success: boolean
  latencyMs: number
  region?: string
  errorClass?: ErrorClass
  error?: string
}

export interface RoutingSummary {
  decisionId: string
  strategy: RoutingStrategy
  explored: boolean
  candidates: RoutingCandidate[]
  attempts: RoutingAttempt[]
  routerOverheadMs: number
}

export interface RoutingInfo extends RoutingSummary {
  provider: string
  cold: boolean
  region?: string
  sizing?: Sizing
}

export interface MigrateSandboxResult {
  sandbox: SandboxInfo
  routing: RoutingSummary
  previousProvider: string
  computeGeneration: number
}

export interface RecoverSandboxResult {
  sandbox: SandboxInfo
  routing: RoutingSummary
  volumeDirty: boolean
}

export interface ExecResult {
  stdout: string
  stderr: string
  exitCode: number
  durationMs: number
  stdoutTruncated: boolean
  stderrTruncated: boolean
  provider?: string
  computeGeneration?: number
  recovered?: boolean
}

export interface ExecMigratedEvent {
  previousProvider: string
  provider: string
  computeGeneration: number
}

export interface ExecRetryEvent {
  reason: string
  previousProvider: string
  provider: string
  computeGeneration: number
  checkpointRestored: boolean
}

export interface Capabilities {
  streamingExec: boolean
  execEnv: boolean
  execCwd: boolean
  execTimeout: boolean
  setTimeout: boolean
  files: boolean
  defaultTemplate?: string
  maxCpu: number
  maxMemoryMb: number
  maxTimeoutS: number
  egressNone: boolean
  hostIsolated: boolean
  volumeBackends?: string[]
  outOfVmVolumeBackends?: string[]
}

export interface LatencySummary {
  count: number
  mean: number
  p50: number
  p95: number
  p99: number
}

export interface ProviderOpStats {
  op: OpType
  count: number
  successes: number
  userErrors: number
  providerFailures: number
  commandTimeouts: number
  successRate: number
  latencyMs: LatencySummary
  warmLatencyMs: LatencySummary
  errorsByClass: Record<string, number>
}

export interface RouteHealth {
  state: BreakerState
  until?: Date
  reason?: string
}

export interface TelemetryCounters {
  enqueued: number
  written: number
  failed: number
  dropped: number
  queued: number
}

export interface ProviderInfo {
  name: string
  health: ProviderHealth
  healthError?: string
  capabilities: Capabilities
  regions: string[]
  routing?: RouteHealth
  stats: ProviderOpStats[]
  warnings: string[]
}

export interface ProvidersResponse {
  windowS: number
  providers: ProviderInfo[]
  telemetry?: TelemetryCounters
}

export interface OpStats {
  provider: string
  region: string
  workloadType: string
  label: string
  op: OpType
  count: number
  successes: number
  userErrors: number
  providerFailures: number
  commandTimeouts: number
  failureRate: number
  latencyMs: LatencySummary
  providerOverheadMs: LatencySummary
  errorsByClass: Record<string, number>
  routerOverheadMeanMs: number
}

export interface CostStats {
  provider: string
  region: string
  workloadType: string
  label: string
  sandboxes: number
  totalCostUsd: number
  successfulExecs: number
  costPerSuccessfulExecUsd: number | null
}

export interface ColdWarmStats {
  provider: string
  region: string
  workloadType: string
  label: string
  op: ColdWarmOp
  cold: boolean
  count: number
  latencyMs: LatencySummary
}

export interface StrategyStats {
  strategy: RoutingStrategy
  chosen: string
  explored: boolean
  decisions: number
  successes: number
  failovers: number
  createLatencyMs: LatencySummary
  routerOverheadMeanMs: number
  endedSandboxes: number
  totalCostUsd: number
  successfulExecs: number
  costPerSuccessfulExecUsd: number | null
}

export interface StatsReport {
  since: Date
  until: Date
  groupBy: GroupByDimension[]
  operations: OpStats[]
  cost: CostStats[]
  coldWarm: ColdWarmStats[]
  strategies: StrategyStats[]
}

export interface HealthStatus {
  status: string
}
