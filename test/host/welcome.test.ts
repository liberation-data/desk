import { describe, expect, it, vi } from 'vitest'
import { connectHost, DESK_PROTOCOL, isHostWelcome, MAX_WELCOME_BODY } from '../../src/core/index.js'
import { createBroadcastRouter, createMemoryHost } from '../../src/host/index.js'

const WELCOME = { title: 'World graph', body: 'Inspect the graph behind this world.\nRead-only.' }

describe('the host\'s welcome', () => {
  it('reaches the app with its role, at once, and an app with none hears none', () => {
    const host = createMemoryHost()
    const app = connectHost(host.connect({ id: 'graph', origin: 'http://127.0.0.1:1', welcome: WELCOME }))
    expect(app.welcome()).toEqual(WELCOME)
    const heard = vi.fn()
    app.onWelcome(heard)
    expect(heard).toHaveBeenCalledWith(WELCOME)
    const plain = connectHost(host.connect({ id: 'plain', origin: 'http://127.0.0.1:2' }))
    const none = vi.fn()
    plain.onWelcome(none)
    expect(plain.welcome()).toBeNull()
    expect(none).not.toHaveBeenCalled()
  })

  it('is told again when the host changes it, and taken back when it drops it, without telling an unchanged role twice', () => {
    const deliver = vi.fn()
    const router = createBroadcastRouter({ deliver })
    router.register({ id: 'graph', origin: 'http://127.0.0.1:1', welcome: WELCOME })
    router.receive('graph', { desk: DESK_PROTOCOL, kind: 'hello' })
    expect(deliver).toHaveBeenLastCalledWith('graph', { desk: DESK_PROTOCOL, kind: 'role', primary: false, welcome: WELCOME })
    deliver.mockClear()
    router.register({ id: 'graph', origin: 'http://127.0.0.1:1', welcome: WELCOME })
    expect(deliver).not.toHaveBeenCalled()
    router.register({ id: 'graph', origin: 'http://127.0.0.1:1' })
    expect(deliver).toHaveBeenLastCalledWith('graph', { desk: DESK_PROTOCOL, kind: 'role', primary: false })
  })

  it('a role without one, as from a host built before it, leaves the app its own', () => {
    let tell: (message: unknown) => void = () => {}
    const app = connectHost({ version: DESK_PROTOCOL, send: vi.fn(), onMessage: (listener: (m: unknown) => void) => ((tell = listener), () => {}) } as never)
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: false, welcome: WELCOME })
    expect(app.welcome()).toEqual(WELCOME)
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: false })
    expect(app.welcome()).toBeNull()
  })

  it('runs a command action at the host, only for an app whose welcome has one', () => {
    const welcomeAction = vi.fn()
    const host = createMemoryHost({ welcomeAction })
    const app = connectHost(host.connect({ id: 'graph', origin: 'http://127.0.0.1:1', welcome: { ...WELCOME, action: { label: 'Open the chat', command: 'open-chat' } } }))
    app.runWelcomeAction()
    expect(welcomeAction).toHaveBeenCalledWith('graph', 'open-chat')
    const linked = connectHost(host.connect({ id: 'docs', origin: 'http://127.0.0.1:2', welcome: { ...WELCOME, action: { label: 'Read more', href: 'https://example.com/guide' } } }))
    linked.runWelcomeAction()
    expect(welcomeAction).toHaveBeenCalledTimes(1)
    host.router.receive('docs', { desk: DESK_PROTOCOL, kind: 'welcome-action' })
    expect(host.router.receive('docs', { desk: DESK_PROTOCOL, kind: 'welcome-action' })).toBe('not granted')
    expect(welcomeAction).toHaveBeenCalledTimes(1)
  })

  it('runs the command at most at a person\'s pace: a page sending more is refused, counted', () => {
    let now = 0
    const welcomeAction = vi.fn()
    const router = createBroadcastRouter({ deliver: () => {}, welcomeAction, clock: { now: () => now, later: () => () => {} } })
    router.register({ id: 'graph', origin: 'http://127.0.0.1:1', welcome: { ...WELCOME, action: { label: 'Open the chat', command: 'open-chat' } } })
    const run = () => router.receive('graph', { desk: DESK_PROTOCOL, kind: 'welcome-action' })
    expect([run(), run(), run()]).toEqual([null, null, 'rate limited'])
    expect(welcomeAction).toHaveBeenCalledTimes(2)
    expect(router.limited('graph')).toBe(1)
    now += 1000
    expect(run()).toBeNull()
    expect(welcomeAction).toHaveBeenCalledTimes(3)
  })

  it('is gone once the connection closes, as the role is: the page is its own again', () => {
    const welcomeAction = vi.fn()
    const host = createMemoryHost({ welcomeAction })
    const app = connectHost(host.connect({ id: 'graph', origin: 'http://127.0.0.1:1', welcome: { ...WELCOME, action: { label: 'Go', command: 'go' } } }))
    app.close()
    expect(app.primary()).toBeNull()
    expect(app.welcome()).toBeNull()
    app.runWelcomeAction()
    expect(welcomeAction).not.toHaveBeenCalled()
  })

  it('a welcome the app refuses, as a newer host\'s may be, leaves it its own and still tells it its role', () => {
    let tell: (message: unknown) => void = () => {}
    const app = connectHost({ version: DESK_PROTOCOL, send: vi.fn(), onMessage: (listener: (m: unknown) => void) => ((tell = listener), () => {}) } as never)
    tell({ desk: DESK_PROTOCOL, kind: 'role', primary: true, welcome: { body: 'x'.repeat(MAX_WELCOME_BODY + 1) } })
    expect(app.primary()).toBe(true)
    expect(app.welcome()).toBeNull()
  })

  it('register refuses a welcome that is not plain text within the limits', () => {
    const router = createBroadcastRouter({ deliver: () => {} })
    expect(() => router.register({ id: 'x', origin: 'http://127.0.0.1:1', welcome: { body: '' } })).toThrow(TypeError)
  })
})

describe('isHostWelcome', () => {
  it.each([
    [{ body: 'Hello' }, true],
    [{ body: 'Two\nlines', title: 'Title', action: { label: 'Go', href: 'https://example.com/' } }, true],
    [{ body: 'Hello', action: { label: 'Go', command: 'open-chat' } }, true],
    [{ body: ' ' }, false],
    [{ body: 'x'.repeat(MAX_WELCOME_BODY + 1) }, false],
    [{ body: 'Hello', title: 'Two\nlines' }, false],
    [{ body: 'Hello', title: 'Two\u2028lines' }, false],
    [{ body: 'Hello', action: { label: 'Two\u2029lines', command: 'x' } }, false],
    [{ body: 'bell \u0007' }, false],
    [{ body: 'Hello', action: { label: 'Go', href: 'javascript:alert(1)' } }, false],
    [{ body: 'Hello', action: { label: 'Go', href: 'file:///etc/passwd' } }, false],
    [{ body: 'Hello', action: { label: 'Go', href: 'https://example.com@elsewhere.test/' } }, false],
    [{ body: 'Hello', action: { label: 'Go', href: 'https://user:pass@example.com/' } }, false],
    [{ body: 'Hello \u202egnp.exe' }, false],
    [{ body: 'Hello', title: 'Hi \u2066there' }, false],
    [{ body: 'Hello', action: { label: 'Go', href: 'https://example.com/', command: 'x' } }, false],
    [{ body: 'Hello', action: { label: '', command: 'x' } }, false],
    [{ body: 'Hello', action: { label: 'Go', command: '' } }, false],
    [{ body: 7 }, false],
    [null, false],
  ])('%j → %s', (value, ok) => {
    expect(isHostWelcome(value)).toBe(ok)
  })
})
