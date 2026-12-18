import { describe, expect, it } from 'vitest'
import { connectHost, DESK_PROTOCOL } from '../../src/core/index.js'
import type { Broadcast, DeskHostBridge, HostToApp } from '../../src/core/index.js'
import { sized } from '../sized.js'

/** A bridge whose host a test speaks for: `hear` sends the app a broadcast from `pub`. */
function bridge() {
  let listener: (message: HostToApp) => void = () => {}
  const fake: DeskHostBridge = {
    version: DESK_PROTOCOL,
    send: () => {},
    onMessage(l) {
      listener = l
      return () => {}
    },
  }
  const hear = (topic: string, payload: unknown, from: Broadcast['from'] = { id: 'pub' }) => listener({ desk: DESK_PROTOCOL, kind: 'broadcast', from, topic, payload })
  return { client: connectHost(fake), hear }
}

/** The topics a handler joining a subscription late is given. */
const late = (client: ReturnType<typeof connectHost>, publisher: string, topic: string) => {
  const topics: string[] = []
  client.subscribe(publisher, topic, b => topics.push(b.topic))
  return topics
}

describe('what a subscription keeps for a handler that joins later', () => {
  it('keeps the last of at most 256 topics, the least recently heard forgotten first', () => {
    const { client, hear } = bridge()
    const first: string[] = []
    client.subscribe('pub', 'x.*', b => first.push(b.topic))
    for (let n = 0; n < 300; n++) hear(`x.${n}`, n)
    // Heard again: the most recent once more.
    hear('x.0', 'again')
    expect(first).toHaveLength(301)
    const topics = late(client, 'pub', 'x.*')
    expect(topics).toHaveLength(256)
    expect(topics[0]).toBe('x.45')
    expect(topics.at(-1)).toBe('x.0')
  })

  it('keeps at most 4 MiB of payloads, as JSON', () => {
    const { client, hear } = bridge()
    client.subscribe('pub', 'x.*', () => {})
    for (let n = 0; n < 10; n++) hear(`x.${n}`, sized(1024 * 1024))
    expect(late(client, 'pub', 'x.*')).toEqual(['x.6', 'x.7', 'x.8', 'x.9'])
    // A smaller one replacing one of them gives back the difference: room for one more beside the rest.
    hear('x.9', 'small')
    hear('x.10', sized(1024 * 1024 - 10))
    expect(late(client, 'pub', 'x.*')).toEqual(['x.6', 'x.7', 'x.8', 'x.9', 'x.10'])
  })

  it('passes on a payload larger than the bound, or not JSON data, without keeping it', () => {
    const { client, hear } = bridge()
    const first: unknown[] = []
    client.subscribe('pub', 'x.*', b => first.push(b.topic))
    hear('x.a', 'kept')
    hear('x.b', 'old')
    hear('x.b', sized(4 * 1024 * 1024 + 1))
    hear('x.c', new Map())
    expect(first).toEqual(['x.a', 'x.b', 'x.b', 'x.c'])
    expect(late(client, 'pub', 'x.*')).toEqual(['x.a'])
  })

  it('always keeps the theme, without counting it', () => {
    const { client, hear } = bridge()
    const primary = { id: 'pub', role: 'primary' as const }
    client.subscribe('primary', '*', () => {})
    hear('theme', { mode: 'dark', look: 'mac', tokens: {} }, primary)
    for (let n = 0; n < 300; n++) hear(`x.${n}`, sized(64 * 1024), primary)
    const topics = late(client, 'primary', '*')
    expect(topics[0]).toBe('theme')
    expect(topics).toHaveLength(1 + Math.floor((4 * 1024 * 1024) / (64 * 1024)))
  })

  it('measures a broadcast once, however many of its subscriptions hear it', () => {
    const { client, hear } = bridge()
    for (const topic of ['*', 'x.*', 'x.a']) client.subscribe('pub', topic, () => {})
    let reads = 0
    hear('x.a', {
      get value() {
        return ++reads
      },
    })
    expect(reads).toBe(1)
    expect(late(client, 'pub', 'x.a')).toEqual(['x.a'])
  })
})

describe("the host's assistant, in an app with no document", () => {
  it('answers that it is off, refuses every set and undo, and watches nothing', async () => {
    let listener: (message: HostToApp) => void = () => {}
    const sent: unknown[] = []
    connectHost({ version: DESK_PROTOCOL, send: m => sent.push(m), onMessage: l => ((listener = l), () => {}) })
    sent.length = 0
    listener({ desk: DESK_PROTOCOL, kind: 'assist-watch', on: true })
    listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 1, verb: 'list' })
    listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 2, verb: 'set', field: 'f1', value: 'x' })
    listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 3, verb: 'undo', field: 'f1' })
    await Promise.resolve()
    expect(sent).toEqual([
      { desk: DESK_PROTOCOL, kind: 'assist-fields', id: 1, list: { fields: [], unlabelled: 0, off: true } },
      { desk: DESK_PROTOCOL, kind: 'assist-result', id: 2, ok: false, reason: 'off' },
      { desk: DESK_PROTOCOL, kind: 'assist-result', id: 3, ok: false, reason: 'off' },
    ])
  })
})
