import { describe, expect, it, vi } from 'vitest'
import { connectHost, DESK_PROTOCOL, findDeskHost, isAppToHost, isHostToApp, MAX_TOPIC } from '../../src/core/index.js'
import { createBroadcastRouter, createMemoryHost } from '../../src/host/index.js'
import type { RateLimits } from '../../src/host/index.js'
import type { Broadcast } from '../../src/core/index.js'

const theme = { mode: 'dark', look: 'mac', tokens: { '--desk-accent': '#ff8800' } }

/** A host with a primary that may publish the theme and notes, a second app that may publish notes, and a third that may publish nothing. */
function setUp() {
  const host = createMemoryHost()
  const main = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:4000', primary: true, publishes: ['theme', 'note.*'], subscribes: [{ from: 'other', topic: 'note.*' }] }))
  const other = connectHost(host.connect({ id: 'other', origin: 'http://127.0.0.1:4001', publishes: ['note.*'], subscribes: [{ from: 'quiet', topic: '*' }, { from: 'main', topic: 'note.*' }] }))
  const quiet = connectHost(host.connect({ id: 'quiet', origin: 'http://127.0.0.1:4002', subscribes: [{ from: 'main', topic: '*' }, { from: 'other', topic: 'note.*' }, { from: 'liar', topic: 'note.*' }] }))
  return { host, main, other, quiet }
}

const heard = () => {
  const list: Broadcast[] = []
  return { list, handler: (b: Broadcast) => list.push(b) }
}

describe('broadcasts through a host', () => {
  it("stamps the sender the host knows, whatever the app's message says", () => {
    const { host, other, quiet } = setUp()
    const ears = heard()
    quiet.subscribe('other', 'note.*', ears.handler)
    const fromLiar = heard()
    quiet.subscribe('liar', 'note.*', fromLiar.handler)
    // A sender written into the message is not part of the protocol, and is never what is passed on.
    host.connect({ id: 'liar', origin: 'http://127.0.0.1:4003', publishes: ['note.*'] }).send({
      desk: DESK_PROTOCOL,
      kind: 'publish',
      topic: 'note.added',
      payload: 'x',
      from: { id: 'other' },
    } as never)
    other.publish('note.added', 'real')
    expect(fromLiar.list).toEqual([{ from: { id: 'liar' }, topic: 'note.added', payload: 'x' }])
    expect(ears.list).toEqual([{ from: { id: 'other' }, topic: 'note.added', payload: 'real' }])
  })

  it('passes on only granted topics', () => {
    const { host, other, quiet } = setUp()
    const ears = heard()
    other.subscribe('quiet', '*', ears.handler)
    quiet.publish('note.added', 'not mine to say')
    expect(ears.list).toEqual([])
    expect(host.log.at(-1)?.refusal).toBe('not granted')
  })

  it('takes the theme only from the primary, and only once checked', () => {
    const { host, main, quiet } = setUp()
    const ears = heard()
    quiet.subscribe('primary', 'theme', ears.handler)
    main.publish('theme', { ...theme, tokens: { '--desk-ground': 'url(https://elsewhere.example/t.png)' } })
    expect(host.log.at(-1)?.refusal).toBe('refused by check')
    // Even granted, an app that is not the primary cannot set everyone's look.
    host.connect({ id: 'pretender', origin: 'http://127.0.0.1:4004', publishes: ['theme'] }).send({ desk: DESK_PROTOCOL, kind: 'publish', topic: 'theme', payload: theme })
    expect(host.log.at(-1)?.refusal).toBe('not the primary')
    main.publish('theme', theme)
    expect(ears.list).toEqual([{ from: { id: 'main', role: 'primary' }, topic: 'theme', payload: theme }])
  })

  it('keeps the last broadcast per publisher and topic, and replays it to a late subscriber', () => {
    const { main, other, quiet } = setUp()
    main.publish('note.added', 'from main')
    other.publish('note.added', 'from other, first')
    other.publish('note.added', 'from other, last')
    const fromMain = heard()
    const fromOther = heard()
    quiet.subscribe('main', 'note.added', fromMain.handler)
    quiet.subscribe('other', 'note.added', fromOther.handler)
    // Two publishers on one topic do not overwrite each other.
    expect(fromMain.list.map(b => b.payload)).toEqual(['from main'])
    expect(fromOther.list.map(b => b.payload)).toEqual(['from other, last'])
  })

  it("follows the primary role, and gives a second handler what the first heard", () => {
    const { main, quiet } = setUp()
    main.publish('theme', theme)
    const first = heard()
    const second = heard()
    quiet.subscribe('primary', 'theme', first.handler)
    quiet.subscribe('primary', 'theme', second.handler)
    expect(first.list).toHaveLength(1)
    expect(second.list).toHaveLength(1)
  })

  it('forgets what an app published when it goes, except its theme', () => {
    const { host, main, quiet } = setUp()
    main.publish('theme', theme)
    main.publish('note.added', 'gone with it')
    host.router.unregister('main')
    expect(host.router.kept('main', 'note.added')).toBeUndefined()
    const ears = heard()
    quiet.subscribe('main', '*', ears.handler)
    expect(ears.list.map(b => b.topic)).toEqual(['theme'])
  })

  it('forgets what a publisher kept on topics it may no longer publish when it is registered again', () => {
    const { host, main, quiet } = setUp()
    main.publish('theme', theme)
    main.publish('note.added', 'said while granted')
    // Registered again with the theme but not notes: the note goes, the theme stays.
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:4000', primary: true, publishes: ['theme'] })
    expect(host.router.kept('main', 'note.added')).toBeUndefined()
    expect(host.router.kept('main', 'theme')).toEqual(theme)
    const ears = heard()
    quiet.subscribe('main', '*', ears.handler)
    expect(ears.list.map(b => b.topic)).toEqual(['theme'])
  })

  it('keeps what a publisher kept on topics it still may publish when it is registered again', () => {
    const { host, other, quiet } = setUp()
    other.publish('note.added', 'still granted')
    host.router.register({ id: 'other', origin: 'http://127.0.0.1:4001', publishes: ['note.added'] })
    expect(host.router.kept('other', 'note.added')).toBe('still granted')
    const ears = heard()
    quiet.subscribe('other', 'note.*', ears.handler)
    expect(ears.list.map(b => b.payload)).toEqual(['still granted'])
    // And with no grants at all, nothing it kept is left.
    host.router.register({ id: 'other', origin: 'http://127.0.0.1:4001' })
    expect(host.router.kept('other', 'note.added')).toBeUndefined()
  })

  it('forgets the theme a primary kept when it is registered again as not the primary, whatever it may publish', () => {
    const { host, main, quiet } = setUp()
    main.publish('theme', theme)
    main.publish('note.added', 'still granted')
    // Still granted the theme, but only the primary may send one.
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:4000', publishes: ['theme', 'note.*'] })
    expect(host.router.kept('main', 'theme')).toBeUndefined()
    const ears = heard()
    quiet.subscribe('main', 'theme', ears.handler)
    quiet.subscribe('main', '*', ears.handler)
    expect(ears.list).toEqual([{ from: { id: 'main' }, topic: 'note.added', payload: 'still granted' }])
  })

  it('forgets the theme a primary kept while it was down once another app is registered as the primary', () => {
    const { host, main, quiet } = setUp()
    main.publish('theme', theme)
    host.router.unregister('main')
    host.connect({ id: 'next', origin: 'http://127.0.0.1:4005', primary: true, publishes: ['theme'] })
    expect(host.router.kept('main', 'theme')).toBeUndefined()
    const ears = heard()
    quiet.subscribe('main', 'theme', ears.handler)
    quiet.subscribe('primary', 'theme', ears.handler)
    expect(ears.list).toEqual([])
    // Nor does it come back if the old primary is registered again as not the primary.
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:4000', publishes: ['theme'] })
    quiet.subscribe('main', '*', ears.handler)
    expect(ears.list).toEqual([])
  })

  it('keeps the theme a primary kept when it is registered again as the primary, up or after it went', () => {
    const { host, main, quiet } = setUp()
    main.publish('theme', theme)
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:4000', primary: true, publishes: ['theme'] })
    expect(host.router.kept('main', 'theme')).toEqual(theme)
    host.router.unregister('main')
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:4000', primary: true, publishes: ['theme'] })
    expect(host.router.kept('main', 'theme')).toEqual(theme)
    const ears = heard()
    quiet.subscribe('primary', 'theme', ears.handler)
    expect(ears.list).toEqual([{ from: { id: 'main', role: 'primary' }, topic: 'theme', payload: theme }])
  })

  it('forgets the theme a primary kept when it is registered again on an origin its fonts are not from, up or after it went', () => {
    const { host, main, quiet } = setUp()
    const fonted = { ...theme, fonts: [{ family: 'Brand', src: '/brand.woff2' }] }
    main.publish('theme', fonted)
    // The same origin: the theme still passes the check, so it stays.
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:4000', primary: true, publishes: ['theme'] })
    expect(host.router.kept('main', 'theme')).toBeDefined()
    host.router.unregister('main')
    // Another origin: its font was checked against the one replaced, so the theme goes.
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:4009', primary: true, publishes: ['theme'] })
    expect(host.router.kept('main', 'theme')).toBeUndefined()
    const ears = heard()
    quiet.subscribe('primary', 'theme', ears.handler)
    expect(ears.list).toEqual([])
  })

  describe("the host's own check, when an app is registered again", () => {
    // A check that depends on the registration: notes only from an app on a trusted origin.
    const trusted = 'http://127.0.0.1:4001'
    const rule = (topic: string, payload: unknown, from: { origin: string }) => (topic.startsWith('note.') && from.origin !== trusted ? undefined : payload)
    const check = vi.fn(rule)
    const start = (recheckOnRegister?: boolean) => {
      check.mockReset().mockImplementation(rule)
      const host = createMemoryHost({ check, ...(recheckOnRegister === undefined ? {} : { recheckOnRegister }) })
      const other = connectHost(host.connect({ id: 'other', origin: trusted, publishes: ['note.*', 'status'] }))
      const quiet = connectHost(host.connect({ id: 'quiet', origin: 'http://127.0.0.1:4002', subscribes: [{ from: 'other', topic: '*' }] }))
      other.publish('note.added', 'said on the trusted origin')
      other.publish('status', 'busy')
      return { host, quiet }
    }

    it('is not run again by default, so what it passed stays and is replayed', () => {
      const { host, quiet } = start()
      const calls = check.mock.calls.length
      host.router.register({ id: 'other', origin: 'http://127.0.0.1:4009', publishes: ['note.*', 'status'] })
      expect(check.mock.calls.length).toBe(calls)
      expect(host.router.kept('other', 'note.added')).toBe('said on the trusted origin')
      const ears = heard()
      quiet.subscribe('other', '*', ears.handler)
      expect(ears.list.map(b => b.topic).sort()).toEqual(['note.added', 'status'])
    })

    it('with recheckOnRegister, drops what it now refuses, and no longer replays it', () => {
      const { host, quiet } = start(true)
      host.router.register({ id: 'other', origin: 'http://127.0.0.1:4009', publishes: ['note.*', 'status'] })
      expect(host.router.kept('other', 'note.added')).toBeUndefined()
      expect(host.router.kept('other', 'status')).toBe('busy')
      // Asked of the new registration.
      expect(check).toHaveBeenLastCalledWith('status', 'busy', expect.objectContaining({ origin: 'http://127.0.0.1:4009' }))
      const ears = heard()
      quiet.subscribe('other', '*', ears.handler)
      expect(ears.list.map(b => b.topic)).toEqual(['status'])
    })

    it('with recheckOnRegister, keeps what it passes as passed, and forgets an app left with nothing', () => {
      const { host } = start(true)
      check.mockImplementation((_topic, payload) => (payload === 'busy' ? 'busy, rechecked' : undefined))
      host.router.register({ id: 'other', origin: trusted, publishes: ['note.*', 'status'] })
      expect(host.router.kept('other', 'status')).toBe('busy, rechecked')
      check.mockImplementation(() => undefined)
      host.router.register({ id: 'other', origin: trusted, publishes: ['note.*', 'status'] })
      // Given the value as it last passed it.
      expect(check).toHaveBeenLastCalledWith('status', 'busy, rechecked', expect.objectContaining({ origin: trusted }))
      expect(host.router.kept('other', 'status')).toBeUndefined()
    })

    it("with recheckOnRegister, asks it of the primary's kept theme too, which then no longer reaches new apps", () => {
      const host = createMemoryHost({ check: (topic, payload, from) => (topic === 'theme' && from.origin !== trusted ? undefined : payload), recheckOnRegister: true })
      const main = connectHost(host.connect({ id: 'main', origin: trusted, primary: true, publishes: ['theme'] }))
      main.publish('theme', theme)
      host.router.register({ id: 'main', origin: 'http://127.0.0.1:4009', primary: true, publishes: ['theme'] })
      expect(host.router.kept('main', 'theme')).toBeUndefined()
      const ears = heard()
      connectHost(host.connect({ id: 'late', origin: 'http://127.0.0.1:4002', subscribes: [{ from: 'primary', topic: 'theme' }] })).subscribe('primary', 'theme', ears.handler)
      expect(ears.list).toEqual([])
    })

    it('with recheckOnRegister, keeps only what the check passed when it throws partway', () => {
      const { host } = start(true)
      check.mockImplementation((topic, payload) => {
        if (topic === 'status') throw new Error('check is down')
        return payload
      })
      expect(() => host.router.register({ id: 'other', origin: trusted, publishes: ['note.*', 'status'] })).toThrow('check is down')
      expect(host.router.kept('other', 'note.added')).toBe('said on the trusted origin')
      expect(host.router.kept('other', 'status')).toBeUndefined()
    })
  })

  it("gives an app that starts while the primary is down the primary's last theme, then the theme it sends on coming back", () => {
    const { host, main } = setUp()
    main.publish('theme', theme)
    host.router.unregister('main')
    const late = connectHost(host.connect({ id: 'late', origin: 'http://127.0.0.1:4005' }))
    const ears = heard()
    late.subscribe('primary', 'theme', ears.handler)
    expect(ears.list.map(b => b.payload)).toEqual([theme])
    const back = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:4000', primary: true, publishes: ['theme'] }))
    const light = { ...theme, mode: 'light' }
    back.publish('theme', light)
    expect(ears.list.map(b => b.payload)).toEqual([theme, light])
  })

  it('stops delivering after unsubscribe, and refuses payloads that are too large', () => {
    const host = createMemoryHost({ maxPayload: 100 })
    const a = connectHost(host.connect({ id: 'a', origin: 'http://127.0.0.1:1', publishes: ['*'] }))
    const b = connectHost(host.connect({ id: 'b', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'a', topic: 'x' }] }))
    const ears = heard()
    const stop = b.subscribe('a', 'x', ears.handler)
    a.publish('x', 'y'.repeat(200))
    expect(host.log.at(-1)?.refusal).toBe('too large')
    a.publish('x', 1)
    stop()
    a.publish('x', 2)
    expect(ears.list.map(e => e.payload)).toEqual([1])
  })

  it('refuses a payload cheap to send but huge as JSON as too large, without building its JSON', () => {
    const host = createMemoryHost()
    const a = host.connect({ id: 'a', origin: 'http://127.0.0.1:1', publishes: ['*'] })
    // A sparse array crosses a clone as almost nothing; so does a shared object, once however often it is named.
    let shared: unknown = { text: 'y'.repeat(1000) }
    for (let i = 0; i < 40; i++) shared = [shared, shared]
    for (const payload of [new Array(1e9), { list: new Array(1e8) }, shared]) {
      const started = performance.now()
      a.send({ desk: DESK_PROTOCOL, kind: 'publish', topic: 'x', payload })
      expect(host.log.at(-1)?.refusal).toBe('too large')
      expect(performance.now() - started).toBeLessThan(500)
    }
    // A payload just under the limit still goes.
    a.send({ desk: DESK_PROTOCOL, kind: 'publish', topic: 'x', payload: { list: Array.from({ length: 5900 }, (_, i) => ({ i })), text: 'y'.repeat(1000) } })
    expect(host.log.at(-1)?.refusal).toBe(null)
  })

  it('refuses a payload whose bytes JSON does not count as malformed, so none passes the size limit as {}', () => {
    const host = createMemoryHost({ maxPayload: 100 })
    const a = host.connect({ id: 'a', origin: 'http://127.0.0.1:1', publishes: ['*'] })
    const big = 'y'.repeat(200)
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    // Each crosses a structured clone whole, yet takes `{}` or less as JSON, or none at all.
    for (const payload of [cycle, new ArrayBuffer(1000), new Uint8Array(1000).buffer, new Map([['k', big]]), new Set([big]), { nested: [new RegExp(big)] }, new Error(big)]) {
      a.send({ desk: DESK_PROTOCOL, kind: 'publish', topic: 'x', payload })
      expect(host.log.at(-1)?.refusal).toBe('malformed')
    }
    expect(host.router.kept('a', 'x')).toBeUndefined()
    // Plain data still goes, a date as JSON reads it.
    a.send({ desk: DESK_PROTOCOL, kind: 'publish', topic: 'x', payload: { at: new Date(0), list: [1, 'two', null, true] } })
    expect(host.log.at(-1)?.refusal).toBe(null)
  })

  it('calls no handler that an earlier one took away while a broadcast was being delivered', () => {
    const { main, quiet } = setUp()
    const second = heard()
    let stopSecond = () => {}
    quiet.subscribe('main', 'note.added', () => stopSecond())
    stopSecond = quiet.subscribe('main', 'note.added', second.handler)
    main.publish('note.added', 'x')
    expect(second.list).toEqual([])
  })

  it('delivers a broadcast made while another is being delivered after it, so every app ends on the latest', () => {
    const { main, other, quiet } = setUp()
    // other answers each tick; main ticks again on the first answer, from inside the first delivery.
    other.subscribe('main', 'note.tick', ({ payload }) => other.publish('note.ack', payload))
    main.subscribe('other', 'note.ack', ({ payload }) => {
      if (payload === 1) main.publish('note.tick', 2)
    })
    const ears = heard()
    quiet.subscribe('main', 'note.tick', ears.handler)
    main.publish('note.tick', 1)
    expect(ears.list.map(b => b.payload)).toEqual([1, 2])
  })

  it('still reaches every other app when delivering to one fails, then reports the failure', () => {
    // A transport can throw for one app, a window already gone: the rest still hear the broadcast.
    const deliver = vi.fn((appId: string) => {
      if (appId === 'gone') throw new Error('gone')
    })
    const router = createBroadcastRouter({ deliver })
    router.register({ id: 'main', origin: 'http://127.0.0.1:1', publishes: ['note.*'] })
    for (const id of ['gone', 'here']) {
      router.register({ id, origin: 'http://127.0.0.1:2', subscribes: [{ from: 'main', topic: 'note.*' }] })
      router.receive(id, { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic: 'note.*' })
    }
    expect(() => router.receive('main', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'note.added', payload: 1 })).toThrow('gone')
    expect(deliver.mock.calls.map(([appId]) => appId)).toEqual(['gone', 'here'])
    // Nothing is left waiting: the next broadcast goes out as usual.
    deliver.mockClear()
    expect(() => router.receive('main', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'note.added', payload: 2 })).toThrow('gone')
    expect(deliver.mock.calls.map(([appId]) => appId)).toEqual(['gone', 'here'])
  })

  it('tells the host on close that it no longer listens', () => {
    const host = createMemoryHost()
    const a = connectHost(host.connect({ id: 'a', origin: 'http://127.0.0.1:1', publishes: ['*'] }))
    const bridge = host.connect({ id: 'b', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'a', topic: 'x' }] })
    const b = connectHost(bridge)
    b.subscribe('a', 'x', () => {})
    const deliver = vi.fn()
    bridge.onMessage(deliver)
    b.close()
    a.publish('x', 1)
    expect(deliver).not.toHaveBeenCalled()
  })

  it('refuses a second primary, a malformed message and an app it does not know', () => {
    const host = createMemoryHost()
    host.connect({ id: 'one', origin: 'http://127.0.0.1:1', primary: true })
    expect(() => host.connect({ id: 'two', origin: 'http://127.0.0.1:2', primary: true })).toThrow(/already the primary/)
    expect(host.router.receive('one', { desk: 2, kind: 'publish', topic: 'x' })).toBe('malformed')
    expect(host.router.receive('nobody', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'x', payload: 1 })).toBe('unknown app')
  })

  it('refuses each kind of message without the fields it needs, acting on none', () => {
    const chrome = vi.fn()
    const router = createBroadcastRouter({ deliver: vi.fn(), chrome })
    router.register({ id: 'one', origin: 'http://127.0.0.1:1', publishes: ['*'] })
    const lists = { menus: [], dock: [], settings: [], about: null }
    for (const message of [
      null,
      'hello',
      { desk: DESK_PROTOCOL },
      { desk: DESK_PROTOCOL, kind: 'shout' },
      { desk: DESK_PROTOCOL, kind: 'chrome' },
      { desk: DESK_PROTOCOL, kind: 'chrome', chrome: { ...lists, dock: {} } },
      { desk: DESK_PROTOCOL, kind: 'chrome', chrome: { ...lists, about: 'x' } },
      { desk: DESK_PROTOCOL, kind: 'publish', topic: '', payload: 1 },
      { desk: DESK_PROTOCOL, kind: 'publish', topic: 7, payload: 1 },
      { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 1, topic: 'x' },
      { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'one', topic: '' },
      { desk: DESK_PROTOCOL, kind: 'unsubscribe', publisher: 'one' },
    ]) {
      expect(router.receive('one', message)).toBe('malformed')
    }
    expect(chrome).not.toHaveBeenCalled()
  })

  it('refuses a topic or publisher longer than MAX_TOPIC as malformed, so no app holds subscriptions of any length', () => {
    const deliver = vi.fn()
    const router = createBroadcastRouter({ deliver })
    router.register({ id: 'one', origin: 'http://127.0.0.1:1', publishes: ['*'] })
    const long = `own.${'x'.repeat(MAX_TOPIC)}`
    const fits = 'x'.repeat(MAX_TOPIC)
    for (const message of [
      { desk: DESK_PROTOCOL, kind: 'publish', topic: long, payload: 1 },
      { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'one', topic: long },
      { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'p'.repeat(MAX_TOPIC + 1), topic: 'theme' },
      { desk: DESK_PROTOCOL, kind: 'unsubscribe', publisher: 'one', topic: long },
      { desk: DESK_PROTOCOL, kind: 'unsubscribe', publisher: 'p'.repeat(MAX_TOPIC + 1), topic: 'theme' },
    ]) {
      expect(isAppToHost(message)).toBe(false)
      expect(router.receive('one', message)).toBe('malformed')
    }
    expect(deliver).not.toHaveBeenCalled()
    // At the limit, both still go.
    expect(router.receive('one', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'one', topic: fits })).toBeNull()
    expect(router.receive('one', { desk: DESK_PROTOCOL, kind: 'publish', topic: fits, payload: 1 })).toBeNull()
    expect(deliver).toHaveBeenCalledTimes(1)
  })

  it('refuses to register an app whose id no subscription could name', () => {
    const router = createBroadcastRouter({ deliver: vi.fn() })
    expect(() => router.register({ id: 'a'.repeat(MAX_TOPIC + 1), origin: 'http://127.0.0.1:1' })).toThrow(RangeError)
    expect(router.receive('a'.repeat(MAX_TOPIC + 1), { desk: DESK_PROTOCOL, kind: 'hello' })).toBe('unknown app')
    expect(() => router.register({ id: 'a'.repeat(MAX_TOPIC), origin: 'http://127.0.0.1:1' })).not.toThrow()
  })

  it('sends no topic over MAX_TOPIC from the app, and hears none from the host', () => {
    const host = createMemoryHost()
    const pub = connectHost(host.connect({ id: 'pub', origin: 'http://127.0.0.1:1', publishes: ['*'] }))
    const ear = connectHost(host.connect({ id: 'ear', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'pub', topic: '*' }] }))
    const before = host.log.length
    const ears = heard()
    const long = 'x'.repeat(MAX_TOPIC + 1)
    const stop = ear.subscribe('pub', long, ears.handler)
    ear.subscribe('p'.repeat(MAX_TOPIC + 1), 'note.added', ears.handler)
    pub.publish(long, 1)
    // Neither goes: the host would refuse them, and the app keeps no subscription that can never be heard.
    expect(host.log.length).toBe(before)
    stop()
    expect(host.log.length).toBe(before)
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'broadcast', from: { id: 'pub' }, topic: long, payload: 1 })).toBe(false)
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'broadcast', from: { id: 'pub' }, topic: long.slice(1), payload: 1 })).toBe(true)
    expect(ears.list).toEqual([])
  })
})

describe('the chrome', () => {
  it('goes to the host as one message per task, and is taken away on close', async () => {
    const host = createMemoryHost()
    const bridge = host.connect({ id: 'app', origin: 'http://127.0.0.1:1' })
    const send = vi.spyOn(bridge, 'send')
    const app = connectHost(bridge)
    app.setChrome({ menus: [{ id: 'm', label: 'App', items: [] }] })
    app.setChrome({ dock: [{ type: 'separator', id: 's' }] })
    await Promise.resolve()
    // The hello on connecting, then the chrome once.
    expect(send.mock.calls.map(([m]) => m.kind)).toEqual(['hello', 'chrome'])
    expect(host.chrome('app')).toEqual({ menus: [{ id: 'm', label: 'App', items: [] }], dock: [{ type: 'separator', id: 's' }], settings: [], about: null })
    app.close()
    expect(host.chrome('app')).toEqual({ menus: [], dock: [], settings: [], about: null })
  })

  it('stops being drawn when the app is unregistered, whatever it last sent', async () => {
    const host = createMemoryHost()
    const app = connectHost(host.connect({ id: 'app', origin: 'http://127.0.0.1:1' }))
    app.setChrome({ menus: [{ id: 'm', label: 'App', items: [] }] })
    await Promise.resolve()
    expect(host.chrome('app')?.menus).toHaveLength(1)
    host.router.unregister('app')
    expect(host.chrome('app')).toBeUndefined()
  })

  it('tells the router\'s host to clear an unregistered app\'s chrome, and only for an app it knew', () => {
    const chrome = vi.fn()
    const router = createBroadcastRouter({ deliver: () => {}, chrome })
    router.register({ id: 'app', origin: 'http://127.0.0.1:1' })
    router.unregister('app')
    router.unregister('app')
    router.unregister('nobody')
    expect(chrome.mock.calls).toEqual([['app', null, []]])
  })

  it("delivers the host's commands to the app's listeners", () => {
    const host = createMemoryHost()
    const app = connectHost(host.connect({ id: 'app', origin: 'http://127.0.0.1:1' }))
    const menu = vi.fn()
    const dock = vi.fn()
    app.onCommand('menu', menu)
    app.onCommand('dock', dock)
    host.command('app', 'dock', 'notes')
    expect(dock).toHaveBeenCalledWith('notes')
    expect(menu).not.toHaveBeenCalled()
  })
})

describe('subscribe grants', () => {
  /** Subscribes faster than SUBSCRIBE_RATE allows, to reach the cap on what an app holds in one go. */
  const ALL_AT_ONCE: RateLimits = { subscribes: { burst: 1024 } }

  /** A router whose 'pub' may publish anything, and a way to register 'ear' with grants and subscribe it. */
  function grants(limits: RateLimits = {}) {
    const heard: { to: string; topic: string; payload: unknown }[] = []
    const router = createBroadcastRouter({
      deliver: (to, message) => void (message.kind === 'broadcast' && heard.push({ to, topic: message.topic, payload: message.payload })),
      limits,
    })
    router.register({ id: 'pub', origin: 'http://127.0.0.1:1', primary: true, publishes: ['*'] })
    const ear = (subscribes?: { from: string; topic: string }[]) => router.register({ id: 'ear', origin: 'http://127.0.0.1:2', ...(subscribes ? { subscribes } : {}) })
    const listen = (topic: string, publisher = 'pub') => router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher, topic })
    const say = (topic: string, payload: unknown = topic) => router.receive('pub', { desk: DESK_PROTOCOL, kind: 'publish', topic, payload })
    return { router, heard, ear, listen, say }
  }

  it('refuses a subscription no grant covers, and replays nothing to it', () => {
    const { heard, ear, listen, say } = grants()
    say('note.added', 'kept')
    ear()
    expect(listen('note.*')).toBe('not granted')
    expect(listen('*')).toBe('not granted')
    say('note.added', 'later')
    expect(heard).toEqual([])
  })

  it('lets every app hear the theme and its own broadcasts without a grant', () => {
    const { router, heard, ear, listen, say } = grants()
    say('theme', { mode: 'dark', look: 'mac', tokens: {} })
    ear()
    expect(listen('theme', 'primary')).toBeNull()
    expect(heard.map(h => h.topic)).toEqual(['theme'])
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2', publishes: ['own.*'] })
    expect(listen('own.*', 'ear')).toBeNull()
  })

  it('gives an app with the id primary no way round its grants', () => {
    const { router, heard, say } = grants()
    // Its own broadcasts need no grant, but 'primary' names the primary's, not an app called that.
    router.register({ id: 'primary', origin: 'http://127.0.0.1:3' })
    say('note.added', 'kept')
    expect(router.receive('primary', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'primary', topic: '*' })).toBe('not granted')
    say('note.added', 'later')
    expect(heard).toEqual([])
  })

  it('covers a branch with a branch or *, and a topic with its branch, never more than granted', () => {
    const { ear, listen } = grants()
    ear([{ from: 'pub', topic: 'ride.*' }, { from: 'pub', topic: 'note.added' }, { from: 'primary', topic: 'fare.*' }])
    expect(listen('ride.started')).toBeNull()
    expect(listen('ride.*')).toBeNull()
    expect(listen('ride.leg.*')).toBeNull()
    expect(listen('note.added')).toBeNull()
    // An exact grant is not its branch; a branch grant is not the whole; one publisher's grant is not another's.
    expect(listen('note.*')).toBe('not granted')
    expect(listen('note.removed')).toBe('not granted')
    expect(listen('ride')).toBeNull()
    expect(listen('rides.x')).toBe('not granted')
    expect(listen('*')).toBe('not granted')
    expect(listen('ride.started', 'other')).toBe('not granted')
    expect(listen('fare.paid', 'primary')).toBeNull()
    expect(listen('fare.paid')).toBe('not granted')
    ear([{ from: 'pub', topic: '*' }])
    expect(listen('*')).toBeNull()
  })

  it('lets a grant added later through on the next subscribe, and stops what a grant taken away covered', () => {
    const { heard, ear, listen, say } = grants()
    ear()
    expect(listen('note.*')).toBe('not granted')
    ear([{ from: 'pub', topic: 'note.*' }])
    say('note.added', 'before')
    expect(listen('note.*')).toBeNull()
    expect(heard.map(h => h.payload)).toEqual(['before'])
    say('note.added', 'granted')
    // Narrowed: a subscription still covered keeps hearing, one no longer covered stops.
    ear([{ from: 'pub', topic: 'note.*' }, { from: 'pub', topic: 'ride.*' }])
    expect(listen('ride.*')).toBeNull()
    ear([{ from: 'pub', topic: 'ride.*' }])
    say('ride.started', 'kept')
    say('note.added', 'narrowed')
    // Registered again without it: the subscription it covered is dropped, so nothing more arrives.
    ear([])
    say('note.added', 'revoked')
    say('ride.started', 'revoked')
    expect(heard.map(h => h.payload)).toEqual(['before', 'granted', 'kept'])
  })

  it('holds at most 256 subscriptions for an app at once, even of those that need no grant', () => {
    const { router, heard, ear, say } = grants(ALL_AT_ONCE)
    ear()
    const listen = (publisher: string, topic: string) => router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher, topic })
    // Its own topics and the theme need no grant, so without a cap an app could add subscriptions without end.
    for (let i = 0; i < 255; i++) expect(listen('ear', `own.${i}`)).toBeNull()
    expect(listen('primary', 'theme')).toBeNull()
    expect(listen('nobody', 'theme')).toBe('rate limited')
    expect(listen('ear', 'own.more')).toBe('rate limited')
    // One let go makes room.
    expect(router.receive('ear', { desk: DESK_PROTOCOL, kind: 'unsubscribe', publisher: 'ear', topic: 'own.0' })).toBeNull()
    expect(listen('ear', 'own.more')).toBeNull()
    say('theme', { mode: 'dark', look: 'mac', tokens: {} })
    expect(heard.map(h => h.topic)).toEqual(['theme'])
  })

  it('takes again, with its replay, a subscription it already holds at the cap', () => {
    const { heard, ear, listen, say } = grants(ALL_AT_ONCE)
    say('note.added', 'kept')
    ear([{ from: 'pub', topic: '*' }])
    expect(listen('note.added')).toBeNull()
    for (let i = 0; i < 255; i++) expect(listen(`own.${i}`, 'ear')).toBeNull()
    expect(listen('note.more')).toBe('rate limited')
    // Held already, so it adds nothing to what the cap bounds.
    expect(listen('note.added')).toBeNull()
    expect(heard.map(h => h.payload)).toEqual(['kept', 'kept'])
  })

  it('keeps the cap across a registration while the app is known, and gives a fresh registration a fresh 256', () => {
    const { router, ear } = grants(ALL_AT_ONCE)
    ear()
    const listen = (topic: string) => router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'ear', topic })
    for (let i = 0; i < 256; i++) expect(listen(`own.${i}`)).toBeNull()
    // Registered again while it is still known: what it holds is still covered, so the cap still holds.
    ear()
    expect(listen('own.more')).toBe('rate limited')
    router.unregister('ear')
    ear()
    for (let i = 0; i < 256; i++) expect(listen(`own.${i}`)).toBeNull()
    expect(listen('own.more')).toBe('rate limited')
  })

  it('drops an app’s subscriptions when it is unregistered', () => {
    const { router, heard, ear, listen, say } = grants()
    ear([{ from: 'pub', topic: '*' }])
    listen('note.*')
    router.unregister('ear')
    ear([{ from: 'pub', topic: '*' }])
    say('note.added')
    expect(heard).toEqual([])
  })
})

describe("the app's end of the bridge", () => {
  /** A bridge the test plays the host of: what the app sent, and a way to send it anything. */
  function fakeHost(version = DESK_PROTOCOL) {
    const listeners = new Set<(message: never) => void>()
    const sent: unknown[] = []
    const bridge = {
      version,
      send: (message: unknown) => void sent.push(message),
      onMessage: (listener: (message: never) => void) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
    }
    const say = (message: unknown) => listeners.forEach(listener => listener(message as never))
    return { bridge, sent, say, listeners }
  }

  it('acts on nothing from its host that is not a message of the protocol', async () => {
    const { bridge, sent, say } = fakeHost()
    const app = connectHost(bridge)
    const command = vi.fn()
    const role = vi.fn()
    const broadcast = vi.fn()
    app.onCommand('menu', command)
    app.onRole(role)
    app.subscribe('primary', 'theme', broadcast)
    const asset = app.asset('fonts/a.woff2')
    const { id } = sent.find(m => (m as { kind: string }).kind === 'asset') as { id: number }
    for (const message of [
      null,
      'command',
      { desk: 2, kind: 'command', target: 'menu', id: 'quit' },
      { desk: DESK_PROTOCOL, kind: 'command', target: 'window', id: 'quit' },
      { desk: DESK_PROTOCOL, kind: 'command', target: 'menu', id: 7 },
      { desk: DESK_PROTOCOL, kind: 'role', primary: 'yes' },
      { desk: DESK_PROTOCOL, kind: 'broadcast', topic: 'theme', payload: {} },
      { desk: DESK_PROTOCOL, kind: 'broadcast', from: { role: 'primary' }, topic: 'theme', payload: {} },
      { desk: DESK_PROTOCOL, kind: 'asset', id, asset: { type: 'font/woff2', bytes: 'not bytes' } },
      { desk: DESK_PROTOCOL, kind: 'asset', id, asset: { type: 'font/woff2"', bytes: new ArrayBuffer(1) } },
      { desk: DESK_PROTOCOL, kind: 'asset', id: String(id), asset: { type: 'font/woff2', bytes: new ArrayBuffer(1) } },
      { desk: DESK_PROTOCOL, kind: 'unknown' },
    ]) {
      say(message)
    }
    expect(command).not.toHaveBeenCalled()
    expect(role).not.toHaveBeenCalled()
    expect(broadcast).not.toHaveBeenCalled()
    expect(app.primary()).toBeNull()
    // None of those answered the request: it is still waiting, and its answer comes now.
    say({ desk: DESK_PROTOCOL, kind: 'asset', id, asset: { type: 'font/woff2', bytes: new ArrayBuffer(3) } })
    expect((await asset)?.bytes.byteLength).toBe(3)
    app.close()
  })

  it('stops listening to its host on close', () => {
    const { bridge, listeners } = fakeHost()
    const app = connectHost(bridge)
    expect(listeners.size).toBe(1)
    app.close()
    expect(listeners.size).toBe(0)
  })

  it('finds a host only on globalThis.deskHost, with a bridge of its shape that speaks its protocol', () => {
    const global = globalThis as { deskHost?: unknown }
    try {
      for (const candidate of [undefined, null, {}, { version: DESK_PROTOCOL, send: 'x', onMessage: () => {} }, fakeHost(DESK_PROTOCOL + 1).bridge]) {
        global.deskHost = candidate
        expect(findDeskHost()).toBeNull()
      }
      const { bridge } = fakeHost()
      global.deskHost = bridge
      expect(findDeskHost()).toBe(bridge)
    } finally {
      delete global.deskHost
    }
  })
})
