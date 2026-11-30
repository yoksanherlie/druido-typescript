import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

export interface MockRequest {
  method: string
  url: string
  path: string
  query: URLSearchParams
  headers: IncomingMessage['headers']
  body: Buffer
  json<T = unknown>(): T
}

export type MockHandler = (req: MockRequest, res: ServerResponse) => void | Promise<void>

export interface MockServer {
  baseUrl: string
  close(): Promise<void>
}

export async function startMockServer(handler: MockHandler): Promise<MockServer> {
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
    const body = Buffer.concat(chunks)
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
    const mockReq: MockRequest = {
      method: req.method ?? 'GET',
      url: req.url ?? '/',
      path: parsed.pathname,
      query: parsed.searchParams,
      headers: req.headers,
      body,
      json: () => JSON.parse(body.toString('utf8')),
    }
    try {
      await handler(mockReq, res)
    } catch (err) {
      if (!res.headersSent) {
        res.statusCode = 500
        res.end(String(err))
      }
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const addr = server.address()
  if (!addr || typeof addr !== 'object') throw new Error('mock server failed to bind')
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}
