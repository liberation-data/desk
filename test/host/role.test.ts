import { describe, expect, it, vi } from 'vitest'
import { connectHost, DESK_PROTOCOL, isHostToApp } from '../../src/core/index.js'
import { createBroadcastRouter, createMemoryHost } from '../../src/host/index.js'

describe('the role', () => {
  it('is said in answer to the hello an app sends on connecting', () => {
    const host = createMemoryHost()
    const primary = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:1', primary: true }))
    const other = connectHost(host.connect({ id: 'ear', origin: 'http://127.0.0.1:2' }))
    expect(primary.primary()).toBe(true)
    expect(other.primary()).toBe(false)
    expect(host.log.filter(l => (l.message as { kind: string }).kind === 'hello').map(l => l.refusal)).toEqual([null, null])
  })

  it('is said again when the host changes it, and a listener hears it at once and on the change', () => {
    const host = createMemoryHost()
    const app = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:1' }))
    const heard = vi.fn()
    app.onRole(heard)
    expect(heard).toHaveBeenCalledWith(false)
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true })
    expect(heard).toHaveBeenLastCalledWith(true)
    expect(app.primary()).toBe(true)
    // The same role again says nothing new.
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true })
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('is a message of its own shape', () => {
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'role', primary: true })).toBe(true)
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'role', primary: 'yes' })).toBe(false)
  })
})

describe('the role, refused or kept', () => {
  it('is not said to an app the host has not registered', () => {
    const deliver = vi.fn()
    const router = createBroadcastRouter({ deliver })
    expect(router.receive('stranger', { desk: DESK_PROTOCOL, kind: 'hello' })).toBe('unknown app')
    expect(deliver).not.toHaveBeenCalled()
  })

  it('is said on a change only to an app that said hello, and is the transport’s app’s alone', () => {
    const deliver = vi.fn()
    const router = createBroadcastRouter({ deliver })
    router.register({ id: 'quiet', origin: 'http://127.0.0.1:1' })
    router.register({ id: 'quiet', origin: 'http://127.0.0.1:1', primary: true })
    expect(deliver).not.toHaveBeenCalled()
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2' })
    router.receive('ear', { desk: DESK_PROTOCOL, kind: 'hello' })
    router.receive('ear', { desk: DESK_PROTOCOL, kind: 'hello' })
    expect(deliver.mock.calls).toEqual([
      ['ear', { desk: DESK_PROTOCOL, kind: 'role', primary: false }],
      ['ear', { desk: DESK_PROTOCOL, kind: 'role', primary: false }],
    ])
    // Unregistered, it is forgotten: registered again, it is told nothing until it says hello again.
    router.unregister('ear')
    router.register({ id: 'quiet', origin: 'http://127.0.0.1:1' })
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2' })
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2', primary: true })
    expect(deliver).toHaveBeenCalledTimes(2)
  })

  it('is told after a registration has taken effect whole, so a transport that throws for a window gone leaves no grant behind', () => {
    let gone = false
    const router = createBroadcastRouter({
      deliver: (to, message) => {
        if (gone && to === 'old') throw new Error('window gone')
        void message
      },
    })
    router.register({ id: 'old', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme', 'note.*'] })
    router.receive('old', { desk: DESK_PROTOCOL, kind: 'hello' })
    router.receive('old', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'theme', payload: { mode: 'dark', look: 'mac', tokens: {} } })
    router.receive('old', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'note.added', payload: 'said' })
    gone = true
    // No longer the primary, and no longer granted notes: its role cannot be told, but the rest holds.
    expect(() => router.register({ id: 'old', origin: 'http://127.0.0.1:1' })).toThrow('window gone')
    expect(router.kept('old', 'note.added')).toBeUndefined()
    expect(router.kept('old', 'theme')).toBeUndefined()
    expect(router.primary()).toBeNull()
  })

  it('is forgotten when the app closes its connection', () => {
    const host = createMemoryHost()
    const app = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:1', primary: true }))
    const heard = vi.fn()
    app.onRole(heard)
    app.close()
    expect(app.primary()).toBeNull()
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:1' })
    expect(heard).toHaveBeenCalledTimes(1)
  })
})

describe('the host drawing the wallpaper', () => {
  /** An app connected to a host that sends what the test tells it, as any host built without the router may. */
  const byHand = () => {
    let tell: (message: unknown) => void = () => {}
    const bridge = { version: DESK_PROTOCOL, send: vi.fn(), onMessage: (listener: (message: unknown) => void) => ((tell = listener), () => {}) } as unknown as Parameters<typeof connectHost>[0]
    const app = connectHost(bridge)
    return { app, tell: (message: unknown) => tell(message) }
  }

  it('is said with the role when the router draws it, and an app hears it at once', () => {
    const host = createMemoryHost({ drawsWallpaper: true })
    const app = connectHost(host.connect({ id: 'ear', origin: 'http://127.0.0.1:2' }))
    expect(app.drawsWallpaper()).toBe(true)
    const heard = vi.fn()
    app.onDrawsWallpaper(heard)
    expect(heard).toHaveBeenCalledWith(true)
  })

  it('is not said by a router that does not draw it: the role is as before, and the app draws its own ground', () => {
    const deliver = vi.fn()
    const router = createBroadcastRouter({ deliver })
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2' })
    router.receive('ear', { desk: DESK_PROTOCOL, kind: 'hello' })
    expect(deliver).toHaveBeenCalledWith('ear', { desk: DESK_PROTOCOL, kind: 'role', primary: false })
    const app = connectHost(createMemoryHost().connect({ id: 'ear', origin: 'http://127.0.0.1:2' }))
    const heard = vi.fn()
    app.onDrawsWallpaper(heard)
    expect(app.drawsWallpaper()).toBe(false)
    expect(heard).not.toHaveBeenCalled()
  })

  it('is false from a host built before it, whose role has no such field, and before any role', () => {
    const { app, tell } = byHand()
    expect(app.drawsWallpaper()).toBe(false)
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: false })
    expect(app.primary()).toBe(false)
    expect(app.drawsWallpaper()).toBe(false)
  })

  it('is told on a change alone, without telling the role again, and taken back on closing', () => {
    const { app, tell } = byHand()
    const roles = vi.fn()
    const draws = vi.fn()
    app.onRole(roles)
    app.onDrawsWallpaper(draws)
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: false })
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: false, drawsWallpaper: true })
    expect(roles).toHaveBeenCalledTimes(1)
    expect(draws.mock.calls).toEqual([[true]])
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: false, drawsWallpaper: true })
    expect(draws).toHaveBeenCalledTimes(1)
    app.close()
    expect(draws.mock.calls).toEqual([[true], [false]])
    expect(app.drawsWallpaper()).toBe(false)
  })

  it('is a boolean or absent in the role', () => {
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'role', primary: true, drawsWallpaper: true })).toBe(true)
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'role', primary: true, drawsWallpaper: 'yes' })).toBe(false)
  })
})

describe('closing, with a wallpaper listener that throws', () => {
  it('still takes the chrome away and stops listening before it tells the listeners', () => {
    let tell: (message: unknown) => void = () => {}
    const stopped = vi.fn()
    const send = vi.fn()
    const bridge = { version: DESK_PROTOCOL, send, onMessage: (listener: (message: unknown) => void) => ((tell = listener), stopped) } as unknown as Parameters<typeof connectHost>[0]
    const app = connectHost(bridge)
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: false, drawsWallpaper: true })
    app.onDrawsWallpaper(draws => {
      if (!draws) throw new Error('listener failed')
    })
    expect(() => app.close()).toThrow('listener failed')
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'chrome' }))
    expect(stopped).toHaveBeenCalled()
    expect(app.drawsWallpaper()).toBe(false)
  })
})
