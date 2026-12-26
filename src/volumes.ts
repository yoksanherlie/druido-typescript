import type {
  ApiCreateCheckpointRequest,
  ApiCreateVolumeRequest,
  ApiListVolumeCheckpointsResponse,
  ApiListVolumeFilesResponse,
  ApiListVolumesResponse,
  ApiVolume,
  ApiVolumeCheckpoint,
} from './api.js'
import type { RequestOptions } from './config.js'
import { InvalidArgumentError, VolumeNotFoundError } from './errors.js'
import { checkPath, toBytes, type UploadData } from './files.js'
import type { HttpClient } from './http.js'
import { toVolumeCheckpoint, toVolumeFileEntry, toVolumeInfo, validateLimit } from './parse.js'
import type { VolumeCheckpoint, VolumeFileEntry, VolumeInfo, VolumeState } from './types.js'

/** Options for `client.volumes.create()`. */
export interface CreateVolumeOptions extends RequestOptions {
  /** Optional unique volume slug per org (at most 64 chars). */
  name?: string
  /** Storage backend name (e.g. `archil`, `local`, `fake`). */
  backend?: string
  /** Preferred storage region. */
  region?: string
  /** Free-form metadata labels returned with the volume. */
  metadata?: Record<string, string>
  /** Existing volume ID to branch from. */
  fromVolumeId?: string
  /** Checkpoint name on `fromVolumeId` to branch from. */
  fromCheckpoint?: string
}

/** Options for `client.volumes.list()`. */
export interface ListVolumesOptions extends RequestOptions {
  backend?: string
  state?: VolumeState
  /** Maximum number of volumes to return (1 to 1000, default 100). */
  limit?: number
}

/** Options for `client.volumes.delete()`. */
export interface DeleteVolumeOptions extends RequestOptions {
  /** Force-revoke an orphaned attachment before deleting. */
  force?: boolean
  /** If `true`, return `false` on 404 instead of throwing {@link VolumeNotFoundError}. */
  missingOk?: boolean
}

function volumePath(id: string): string {
  return `/v1/volumes/${encodeURIComponent(id)}`
}

/** Durable POSIX volume resource (`client.volumes`). */
export class Volumes {
  /** @internal */
  constructor(private readonly http: HttpClient) {}

  /** Creates or branches a durable volume. Never retried. */
  async create(opts: CreateVolumeOptions = {}): Promise<VolumeInfo> {
    if (opts.name !== undefined && (typeof opts.name !== 'string' || opts.name.length > 64)) {
      throw new InvalidArgumentError('name must be a string of at most 64 characters', { code: 'invalid_argument' })
    }
    if (opts.fromCheckpoint !== undefined && !opts.fromVolumeId) {
      throw new InvalidArgumentError('fromCheckpoint requires fromVolumeId', { code: 'invalid_argument' })
    }
    const body: ApiCreateVolumeRequest = {}
    if (opts.name !== undefined) body.name = opts.name
    if (opts.backend !== undefined) body.backend = opts.backend
    if (opts.region !== undefined) body.region = opts.region
    if (opts.metadata && Object.keys(opts.metadata).length > 0) body.metadata = { ...opts.metadata }
    if (opts.fromVolumeId !== undefined) body.from_volume_id = opts.fromVolumeId
    if (opts.fromCheckpoint !== undefined) body.from_checkpoint = opts.fromCheckpoint

    const raw = await this.http.json<ApiVolume>({
      method: 'POST',
      path: '/v1/volumes',
      json: body,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: false,
    })
    return toVolumeInfo(raw)
  }

  /** Lists volumes owned by the caller. */
  async list(opts: ListVolumesOptions = {}): Promise<VolumeInfo[]> {
    const limit = validateLimit(opts.limit)
    const raw = await this.http.json<ApiListVolumesResponse>({
      method: 'GET',
      path: '/v1/volumes',
      query: {
        backend: opts.backend,
        state: opts.state,
        limit,
      },
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return (raw.volumes ?? []).map(toVolumeInfo)
  }

  /** Fetches volume details and lease state. */
  async get(volumeId: string, opts: RequestOptions = {}): Promise<VolumeInfo> {
    const raw = await this.http.json<ApiVolume>({
      method: 'GET',
      path: volumePath(volumeId),
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return toVolumeInfo(raw)
  }

  /** Deletes a volume by ID. Pass `force: true` to revoke an orphaned attachment. Never retried. */
  async delete(volumeId: string, opts: DeleteVolumeOptions = {}): Promise<boolean> {
    const missingOk = opts.missingOk ?? false
    try {
      await this.http.empty({
        method: 'DELETE',
        path: volumePath(volumeId),
        query: opts.force ? { force: 'true' } : undefined,
        timeoutS: opts.requestTimeout,
        signal: opts.signal,
        retry: false,
      })
      return true
    } catch (err) {
      if (missingOk && err instanceof VolumeNotFoundError && err.statusCode === 404) return false
      throw err
    }
  }

  /** Runs a flush barrier on the volume's active attachment and marks it synced. Never retried. */
  async sync(volumeId: string, opts: RequestOptions = {}): Promise<VolumeInfo> {
    const raw = await this.http.json<ApiVolume>({
      method: 'POST',
      path: `${volumePath(volumeId)}/sync`,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: false,
    })
    return toVolumeInfo(raw)
  }

  /** Creates a named checkpoint of a volume. Never retried. */
  async createCheckpoint(volumeId: string, name: string, opts: RequestOptions = {}): Promise<VolumeCheckpoint> {
    if (typeof name !== 'string' || name.trim() === '' || name.length > 64) {
      throw new InvalidArgumentError('name must be a non-empty string of at most 64 characters', {
        code: 'invalid_argument',
      })
    }
    const body: ApiCreateCheckpointRequest = { name }
    const raw = await this.http.json<ApiVolumeCheckpoint>({
      method: 'POST',
      path: `${volumePath(volumeId)}/checkpoints`,
      json: body,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: false,
    })
    return toVolumeCheckpoint(raw)
  }

  /** Lists checkpoints of a volume. */
  async listCheckpoints(volumeId: string, opts: RequestOptions = {}): Promise<VolumeCheckpoint[]> {
    const raw = await this.http.json<ApiListVolumeCheckpointsResponse>({
      method: 'GET',
      path: `${volumePath(volumeId)}/checkpoints`,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return (raw.checkpoints ?? []).map(toVolumeCheckpoint)
  }

  /** Reads a file directly from a volume without booting compute. */
  async readFile(volumeId: string, path: string, opts: RequestOptions = {}): Promise<Uint8Array> {
    checkPath(path)
    return this.http.bytes({
      method: 'GET',
      path: `${volumePath(volumeId)}/files`,
      query: { path },
      accept: 'application/octet-stream',
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
  }

  /** Writes a file directly into a volume without booting compute. Never retried. */
  async writeFile(volumeId: string, path: string, data: UploadData, opts: RequestOptions = {}): Promise<void> {
    checkPath(path)
    const bytes = await toBytes(data)
    await this.http.empty({
      method: 'PUT',
      path: `${volumePath(volumeId)}/files`,
      query: { path },
      bytes,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: false,
    })
  }

  /** Lists directory entries directly inside a volume without booting compute. */
  async listFiles(volumeId: string, dir?: string, opts: RequestOptions = {}): Promise<VolumeFileEntry[]> {
    const raw = await this.http.json<ApiListVolumeFilesResponse>({
      method: 'GET',
      path: `${volumePath(volumeId)}/files`,
      query: dir ? { dir } : undefined,
      accept: 'application/json',
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    return (raw.entries ?? []).map(toVolumeFileEntry)
  }
}
