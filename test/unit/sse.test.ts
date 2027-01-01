import { describe, expect, it } from 'vitest'
import { SSEParser } from '../../src/sse.js'

describe('SSEParser', () => {
  const encode = (s: string) => new TextEncoder().encode(s)

  it('parses events and ignores comments', () => {
    const p = new SSEParser()
    const events = p.push(
      encode(
        ': keepalive\n' +
          'event: stdout\ndata: {"data":"hello\\n"}\n\n' +
          'event: exit\ndata: {"exit_code":0,"duration_ms":12.5}\n\n',
      ),
    )
    expect(events).toEqual([
      { event: 'stdout', data: '{"data":"hello\\n"}' },
      { event: 'exit', data: '{"exit_code":0,"duration_ms":12.5}' },
    ])
    expect(p.end()).toEqual([])
  })

  it('handles multi-byte UTF-8 and CRLF split across single-byte chunks', () => {
    const raw = encode('\ufeffevent: stdout\r\ndata: {"data":"héllo 👋"}\r\n\r\ndata: line1\rdata: line2\r\r')
    const p = new SSEParser()
    const events = []
    for (let i = 0; i < raw.length; i++) {
      events.push(...p.push(raw.subarray(i, i + 1)))
    }
    events.push(...p.end())
    expect(events).toEqual([
      { event: 'stdout', data: '{"data":"héllo 👋"}' },
      { event: 'message', data: 'line1\nline2' },
    ])
  })

  it('discards unterminated trailing events on EOF', () => {
    const p = new SSEParser()
    expect(p.push(encode('event: stdout\ndata: {"data":"partial"}\n'))).toEqual([])
    expect(p.end()).toEqual([])
  })
})
