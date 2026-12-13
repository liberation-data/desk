import { describe, expect, it } from 'vitest'
import { hostLogs, MAX_LOG_BATCH, MAX_LOG_PAGE, MAX_LOG_SOURCE, MAX_LOG_SOURCE_ID, MAX_LOG_SOURCES, MAX_LOG_TEXT } from '../../src/core/index.js'
import type { DeskHostLogs, DeskLogBatch, DeskLogLine } from '../../src/core/index.js'

const at = (n: number, text = `line ${n}`): DeskLogLine => ({ n, time: null, level: 'info', source: 'Server', text })

/** A host sharing one log, `server`: `send` passes the app a live batch as the host would, unchecked. */
function host(theirs: Partial<DeskHostLogs> = {}) {
  let listener: (batch: DeskLogBatch) => void = () => {}
  const calls: string[] = []
  const logs: DeskHostLogs = {
    sources: async () => [{ id: 'server', name: 'Server' }],
    start: async source => ({ lines: source === 'server' ? [at(1), at(2)] : [], older: 0 }),
    stop: source => calls.push(`stop ${source}`),
    older: async (source, before) => ({ lines: source === 'server' ? [at(before - 1)] : [], older: null }),
    onLines(source, l) {
      calls.push(`listen ${source}`)
      listener = l
      return () => calls.push(`unsubscribe ${source}`)
    },
    ...theirs,
  }
  return { bridge: { logs }, send: (batch: unknown) => listener(batch as DeskLogBatch), calls }
}

describe("the host's logs (deskHost.logs)", () => {
  it('is null when the host shares none, or shares something that is not a log', () => {
    expect(hostLogs(undefined)).toBeNull()
    expect(hostLogs({})).toBeNull()
    expect(hostLogs({ logs: { start: () => {} } })).toBeNull()
    const { sources: _, ...withoutSources } = host().bridge.logs
    expect(hostLogs({ logs: withoutSources })).toBeNull()
  })

  it('is found on globalThis.deskHost when no host is named', () => {
    const g = globalThis as { deskHost?: unknown }
    g.deskHost = host().bridge
    try {
      expect(hostLogs()).not.toBeNull()
    } finally {
      delete g.deskHost
    }
  })

  it('passes on the lines the host holds, where earlier ones end, and pages of earlier lines', async () => {
    const logs = hostLogs(host().bridge)!
    expect(await logs.start('server')).toEqual({ lines: [at(1), at(2)], older: 0 })
    expect(await logs.older('server', 5)).toEqual({ lines: [at(4)], older: null })
  })

  it('passes stop and unsubscribe through to the host', () => {
    const h = host()
    const logs = hostLogs(h.bridge)!
    logs.onLines('server', () => {})()
    logs.stop('server')
    expect(h.calls).toEqual(['listen server', 'unsubscribe server', 'stop server'])
  })

  it('answers null when the host does, or answers something that is not a page', async () => {
    expect(await hostLogs(host({ start: async () => null }).bridge)!.start('server')).toBeNull()
    expect(await hostLogs(host({ older: async () => 'nonsense' as never }).bridge)!.older('server', 3)).toBeNull()
  })

  it('leaves out lines that are not lines, and cuts text and source to their bounds', async () => {
    const long = 'x'.repeat(MAX_LOG_TEXT + 10)
    const odd = [at(1), { n: 1.5, time: null, level: 'info', source: '', text: '' }, { ...at(2), level: 'debug' }, null, { ...at(3, long), source: 's'.repeat(99) }]
    const page = await hostLogs(host({ start: async () => ({ lines: odd as DeskLogLine[], older: Number.NaN }) }).bridge)!.start('server')
    expect(page!.lines.map(l => l.n)).toEqual([1, 3])
    expect(page!.lines[1]!.text).toHaveLength(MAX_LOG_TEXT)
    expect(page!.lines[1]!.text.endsWith('…')).toBe(true)
    expect(page!.lines[1]!.source).toHaveLength(MAX_LOG_SOURCE)
    expect(page!.older).toBeNull()
  })

  it('keeps the newest lines of a page past its bound', async () => {
    const many = Array.from({ length: MAX_LOG_PAGE + 3 }, (_, i) => at(i))
    const page = await hostLogs(host({ start: async () => ({ lines: many, older: null }) }).bridge)!.start('server')
    expect(page!.lines).toHaveLength(MAX_LOG_PAGE)
    expect(page!.lines[0]!.n).toBe(3)
  })

  it('keeps the newest lines of a live batch past its bound, counting the rest as dropped', () => {
    const h = host()
    const heard: DeskLogBatch[] = []
    hostLogs(h.bridge)!.onLines('server', batch => heard.push(batch))
    h.send({ lines: Array.from({ length: MAX_LOG_BATCH + 5 }, (_, i) => at(i)), dropped: 2 })
    expect(heard[0]!.lines).toHaveLength(MAX_LOG_BATCH)
    expect(heard[0]!.lines[0]!.n).toBe(5)
    expect(heard[0]!.dropped).toBe(7)
  })

  it('passes a batch of only dropped lines on, and nothing for an empty or malformed one', () => {
    const h = host()
    const heard: DeskLogBatch[] = []
    hostLogs(h.bridge)!.onLines('server', batch => heard.push(batch))
    h.send({ lines: [], dropped: 4 })
    h.send({ lines: [], dropped: 0 })
    h.send(null)
    h.send({ lines: 'no', dropped: -3 })
    expect(heard).toEqual([{ lines: [], dropped: 4 }])
  })

  it('answers null when the host throws or rejects, and stops quietly when its stop throws', async () => {
    const failing = host({
      start: () => {
        throw new Error('gone')
      },
      older: async () => Promise.reject(new Error('gone')),
      stop: () => {
        throw new Error('gone')
      },
    })
    const logs = hostLogs(failing.bridge)!
    expect(await logs.start('server')).toBeNull()
    expect(await logs.older('server', 3)).toBeNull()
    expect(() => logs.stop('server')).not.toThrow()
  })

  it('subscribes quietly when the host throws as the app subscribes, or answers no unsubscribe', () => {
    const throwing = hostLogs(host({ onLines: () => { throw new Error('gone') } }).bridge)!
    expect(() => throwing.onLines('server', () => {})()).not.toThrow()
    const odd = hostLogs(host({ onLines: () => 'nonsense' as never }).bridge)!
    expect(() => odd.onLines('server', () => {})()).not.toThrow()
  })

  it("calls the host's methods on the host's log, so a class instance keeps its this", async () => {
    class Logs {
      held = [at(7)]
      async start() {
        return { lines: this.held, older: null }
      }
      stop() {}
      async older() {
        return { lines: this.held, older: null }
      }
      onLines() {
        return () => {}
      }
      async sources() {
        return [{ id: 'server', name: 'Server' }]
      }
    }
    const logs = hostLogs({ logs: new Logs() })!
    expect(await logs.start('server')).toEqual({ lines: [at(7)], older: null })
    expect(await logs.older('server', 7)).toEqual({ lines: [at(7)], older: null })
  })

  it("cuts a line's time, and passes text of exactly MAX_LOG_TEXT whole", async () => {
    const exact = 'y'.repeat(MAX_LOG_TEXT)
    const sent = [{ ...at(1, exact), time: `2026-12-14T00:00:00.000Z${'9'.repeat(50)}` }]
    const page = await hostLogs(host({ start: async () => ({ lines: sent, older: 1.5 }) }).bridge)!.start('server')
    expect(page!.lines[0]!.time).toHaveLength(40)
    expect(page!.lines[0]!.text).toBe(exact)
    expect(page!.older).toBeNull()
  })

  it("unsubscribes quietly when the host's unsubscribe throws", () => {
    const logs = hostLogs(host({ onLines: () => () => { throw new Error('gone') } }).bridge)!
    expect(() => logs.onLines('server', () => {})()).not.toThrow()
  })

  it('lists the sources the host shares, and asks each by its id', async () => {
    const h = host()
    const logs = hostLogs(h.bridge)!
    expect(await logs.sources()).toEqual([{ id: 'server', name: 'Server' }])
    expect(await logs.start('desktop')).toEqual({ lines: [], older: 0 })
    expect(await logs.start('server')).toEqual({ lines: [at(1), at(2)], older: 0 })
    expect(await logs.older('desktop', 5)).toEqual({ lines: [], older: null })
    expect(await logs.older('server', 5)).toEqual({ lines: [at(4)], older: null })
    logs.onLines('desktop', () => {})()
    logs.stop('desktop')
    expect(h.calls).toEqual(['listen desktop', 'unsubscribe desktop', 'stop desktop'])
  })

  it('leaves out sources that are not sources, repeats and ids too long, cuts names, and keeps at most MAX_LOG_SOURCES', async () => {
    const odd = [
      { id: 'a', name: 'n'.repeat(99) },
      { id: 'a', name: 'again' },
      { id: '', name: 'empty' },
      { id: 'i'.repeat(MAX_LOG_SOURCE_ID + 1), name: 'long' },
      { id: 7, name: 'number' },
      null,
      ...Array.from({ length: MAX_LOG_SOURCES + 2 }, (_, i) => ({ id: `s${i}`, name: `S${i}` })),
    ]
    const listed = await hostLogs(host({ sources: async () => odd as never }).bridge)!.sources()
    expect(listed).toHaveLength(MAX_LOG_SOURCES)
    expect(listed[0]).toEqual({ id: 'a', name: 'n'.repeat(MAX_LOG_SOURCE) })
    expect(listed[1]).toEqual({ id: 's0', name: 'S0' })
  })

  it('lists no sources when the host throws, rejects or answers something that is not a list', async () => {
    const throwing = () => {
      throw new Error('gone')
    }
    expect(await hostLogs(host({ sources: throwing }).bridge)!.sources()).toEqual([])
    expect(await hostLogs(host({ sources: async () => Promise.reject(new Error('gone')) }).bridge)!.sources()).toEqual([])
    expect(await hostLogs(host({ sources: async () => 'nonsense' as never }).bridge)!.sources()).toEqual([])
  })
})
