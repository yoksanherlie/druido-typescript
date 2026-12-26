import type { RequestOptions } from './config.js'
import { InvalidArgumentError } from './errors.js'
import type { HttpClient } from './http.js'

/** Data accepted by `sb.files.write()`. */
export type UploadData =
  | string
  | Uint8Array
  | ArrayBuffer
  | ArrayBufferView
  | Blob
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array>

/** Options for file read and write operations. */
export interface FileOptions extends RequestOptions {
  /** Optional label for this operation in `GET /v1/stats?group_by=label`. */
  label?: string
}

/** Read and write files inside a sandbox (`sb.files`). */
export class SandboxFiles {
  /** @internal */
  constructor(
    private readonly sandboxId: string,
    private readonly http: HttpClient,
  ) {}

  private endpoint(): string {
    return `/v1/sandboxes/${encodeURIComponent(this.sandboxId)}/files`
  }

  /** Reads a file and returns its raw bytes. */
  async readBytes(path: string, opts: FileOptions = {}): Promise<Uint8Array> {
    checkPath(path)
    return this.http.bytes({
      method: 'GET',
      path: this.endpoint(),
      query: { path, label: opts.label || undefined },
      accept: 'application/octet-stream',
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
  }

  /** Reads a file and decodes it as UTF-8 text. */
  async readText(path: string, opts: FileOptions = {}): Promise<string> {
    return new TextDecoder().decode(await this.readBytes(path, opts))
  }

  /** Opens a file as a byte stream. The request timeout bounds receiving headers only. */
  async readStream(path: string, opts: FileOptions = {}): Promise<ReadableStream<Uint8Array>> {
    checkPath(path)
    const r = await this.http.open({
      method: 'GET',
      path: this.endpoint(),
      query: { path, label: opts.label || undefined },
      accept: 'application/octet-stream',
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: true,
    })
    r.stopTimer()
    const body = r.response.body
    if (!body) {
      r.close()
      return new ReadableStream({ start: (c) => c.close() })
    }
    const reader = body.getReader()
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read()
          if (done) {
            r.close()
            controller.close()
          } else {
            controller.enqueue(value)
          }
        } catch (err) {
          r.close()
          controller.error(r.translate(err))
        }
      },
      async cancel(reason) {
        r.close()
        await reader.cancel(reason)
      },
    })
  }

  /** Creates or overwrites a file (creating missing parent directories). Never retried. */
  async write(path: string, data: UploadData, opts: FileOptions = {}): Promise<void> {
    checkPath(path)
    const bytes = await toBytes(data)
    await this.http.empty({
      method: 'PUT',
      path: this.endpoint(),
      query: { path, label: opts.label || undefined },
      bytes,
      timeoutS: opts.requestTimeout,
      signal: opts.signal,
      retry: false,
    })
  }
}

export function checkPath(path: string): void {
  if (typeof path !== 'string' || path === '') {
    throw new InvalidArgumentError('path must be a non-empty string', { code: 'invalid_argument' })
  }
}

export async function toBytes(data: UploadData): Promise<Uint8Array> {
  if (typeof data === 'string') return new TextEncoder().encode(data)
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if (typeof Blob !== 'undefined' && data instanceof Blob) return new Uint8Array(await data.arrayBuffer())
  const chunks: Uint8Array[] = []
  if (typeof (data as ReadableStream<Uint8Array>).getReader === 'function') {
    const reader = (data as ReadableStream<Uint8Array>).getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
    }
  } else if (data !== null && typeof data === 'object' && Symbol.asyncIterator in data) {
    for await (const c of data as AsyncIterable<Uint8Array>) chunks.push(c)
  } else {
    throw new InvalidArgumentError('unsupported data type for files.write()', { code: 'invalid_argument' })
  }
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer())
}
