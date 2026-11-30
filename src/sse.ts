export interface SSEEvent {
  /** Event type; `message` when the stream gave none. */
  event: string
  /** Data lines joined with `\n`. */
  data: string
}

/**
 * Incremental WHATWG `text/event-stream` parser: safe UTF-8 decoding across
 * chunk boundaries, `\n`, `\r`, and `\r\n` line endings (including split
 * `\r\n`), leading BOM stripping, comment ignoring, multi-line `data`, and
 * discarding unterminated trailing events on EOF.
 */
export class SSEParser {
  private readonly decoder = new TextDecoder('utf-8')
  private buf = ''
  private sawCR = false
  private first = true
  private eventType = ''
  private dataLines: string[] = []
  private hasData = false

  push(chunk: Uint8Array | string): SSEEvent[] {
    let text = typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true })
    if (this.first && text.length > 0) {
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
      this.first = false
    }
    return this.consume(text)
  }

  end(): SSEEvent[] {
    const rest = this.decoder.decode()
    const out = rest ? this.consume(rest) : []
    if (this.buf.length > 0) {
      this.processLine(this.buf)
      this.buf = ''
    }
    return out
  }

  private consume(text: string): SSEEvent[] {
    const out: SSEEvent[] = []
    if (text.length === 0) return out
    let start = 0
    let i = 0
    if (this.sawCR && text.charCodeAt(0) === 0x0a) {
      start = i = 1
    }
    this.sawCR = false
    for (; i < text.length; i++) {
      const c = text.charCodeAt(i)
      if (c !== 0x0a && c !== 0x0d) continue
      const line = this.buf + text.slice(start, i)
      this.buf = ''
      if (c === 0x0d) {
        if (i + 1 < text.length) {
          if (text.charCodeAt(i + 1) === 0x0a) i++
        } else {
          this.sawCR = true
        }
      }
      start = i + 1
      const ev = this.processLine(line)
      if (ev) out.push(ev)
    }
    this.buf += text.slice(start)
    return out
  }

  private processLine(line: string): SSEEvent | undefined {
    if (line === '') return this.dispatch()
    if (line.charCodeAt(0) === 0x3a) return undefined
    const colon = line.indexOf(':')
    let field: string
    let value: string
    if (colon === -1) {
      field = line
      value = ''
    } else {
      field = line.slice(0, colon)
      value = line.slice(colon + 1)
      if (value.charCodeAt(0) === 0x20) value = value.slice(1)
    }
    switch (field) {
      case 'event':
        this.eventType = value
        break
      case 'data':
        this.dataLines.push(value)
        this.hasData = true
        break
    }
    return undefined
  }

  private dispatch(): SSEEvent | undefined {
    const hasData = this.hasData
    const ev: SSEEvent = { event: this.eventType || 'message', data: this.dataLines.join('\n') }
    this.eventType = ''
    this.dataLines = []
    this.hasData = false
    return hasData ? ev : undefined
  }
}

/** Reads a byte stream and yields SSE events. Cancels the stream if the consumer stops early. */
export async function* readSSE(body: ReadableStream<Uint8Array>): AsyncGenerator<SSEEvent> {
  const parser = new SSEParser()
  const reader = body.getReader()
  let finished = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        finished = true
        yield* parser.end()
        return
      }
      if (value && value.length > 0) yield* parser.push(value)
    }
  } finally {
    if (!finished) {
      try {
        await reader.cancel()
      } catch {
        // already errored or closed
      }
    }
    try {
      reader.releaseLock()
    } catch {
      // nothing to release
    }
  }
}
