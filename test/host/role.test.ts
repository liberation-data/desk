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
