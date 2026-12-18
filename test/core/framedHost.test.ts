// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL, findDeskHost, framedHost } from '../../src/core/index.js'
import type { FramedWindow, HostToApp } from '../../src/core/index.js'

const HOST = 'http://127.0.0.1:8042'
const role: HostToApp = { desk: DESK_PROTOCOL, kind: 'role', primary: false }

/** A framed page's window whose parent records what is posted to it, and which a test delivers messages to. */
function framed(ancestorOrigins?: string[]) {
  const posted: { message: unknown; origin: string }[] = []
  const parent = { postMessage: (message: unknown, origin: string) => posted.push({ message, origin }) }
  const listeners = new Set<(event: MessageEvent) => void>()
  const win: FramedWindow = {
    parent,
    ...(ancestorOrigins ? { location: { ancestorOrigins } } : {}),
    addEventListener: (_type, l) => listeners.add(l),
    removeEventListener: (_type, l) => listeners.delete(l),
  }
  const deliver = (data: unknown, origin: string, source: unknown = parent) => {
    for (const l of [...listeners]) l({ data, origin, source } as MessageEvent)
  }
  return { win, parent, posted, deliver, listening: () => listeners.size }
}

describe('framedHost: an app takes as its host only a framing page it names', () => {
  it('is no host for a page that is not framed, or that names no origin', () => {
    const top = { parent: null, addEventListener: () => {}, removeEventListener: () => {} } satisfies FramedWindow
    expect(framedHost([HOST], top)).toBeNull()
    // A top-level window is its own parent.
    const self: { parent: unknown } & Omit<FramedWindow, 'parent'> = { parent: null, addEventListener: () => {}, removeEventListener: () => {} }
    self.parent = self
    expect(framedHost([HOST], self as FramedWindow)).toBeNull()
    expect(framedHost([], framed().win)).toBeNull()
    expect(framedHost(['*', 'not a url', 'http://127.0.0.1:8042/path', 'javascript:alert(1)'], framed().win)).toBeNull()
  })

  it('is no host when the browser says the page is framed at an origin it does not name', () => {
    expect(framedHost([HOST], framed(['https://evil.example']).win)).toBeNull()
  })

  it('sends only to the origins it names, never to *, and to the host alone once the host has spoken', () => {
    const { win, posted, deliver } = framed()
    const bridge = framedHost([HOST, 'http://localhost:8042'], win)!
    bridge.onMessage(() => {})
    bridge.send({ desk: DESK_PROTOCOL, kind: 'hello' })
    expect(posted.map((p) => p.origin)).toEqual([HOST, 'http://localhost:8042'])
    deliver(role, HOST)
    posted.length = 0
    bridge.send({ desk: DESK_PROTOCOL, kind: 'hello' })
    expect(posted.map((p) => p.origin)).toEqual([HOST])
  })

  it('knows its host at once where the browser names the framing origin', () => {
    const { win, posted } = framed([HOST])
    framedHost([HOST, 'http://localhost:8042'], win)!.send({ desk: DESK_PROTOCOL, kind: 'hello' })
    expect(posted.map((p) => p.origin)).toEqual([HOST])
  })

  it('hears only its parent, at an origin it names, with a message a host sends', () => {
    const { win, deliver } = framed()
    const heard: HostToApp[] = []
    framedHost([HOST], win)!.onMessage((m) => heard.push(m))
    deliver(role, 'https://evil.example')
    deliver(role, HOST, { postMessage: () => {} })
    deliver({ desk: DESK_PROTOCOL, kind: 'nonsense' }, HOST)
    deliver({ ...role, desk: 99 }, HOST)
    expect(heard).toEqual([])
    deliver(role, HOST)
    expect(heard).toEqual([role])
  })

  it('once it has heard its host, no longer hears another origin it names', () => {
    const { win, deliver } = framed()
    const heard: string[] = []
    framedHost([HOST, 'http://localhost:8042'], win)!.onMessage(() => heard.push('heard'))
    deliver(role, HOST)
    deliver(role, 'http://localhost:8042')
    expect(heard).toEqual(['heard'])
  })

  it('stops listening once its last listener goes', () => {
    const { win, listening } = framed()
    const bridge = framedHost([HOST], win)!
    const stop = bridge.onMessage(() => {})
    expect(listening()).toBe(1)
    stop()
    expect(listening()).toBe(0)
  })

  it('is found from the meta tag only in a frame, and a preload’s bridge wins over it', () => {
    const meta = document.createElement('meta')
    meta.name = 'desk-host-origins'
    meta.content = HOST
    document.head.append(meta)
    const page = globalThis as { deskHost?: unknown }
    try {
      // This test's page is the top window: the tag makes no host of it.
      expect(findDeskHost()).toBeNull()
      const preload = { version: DESK_PROTOCOL, send: () => {}, onMessage: () => () => {} }
      page.deskHost = preload
      expect(findDeskHost()).toBe(preload)
    } finally {
      meta.remove()
      delete page.deskHost
    }
  })

  it('reads nothing from the document when the page is not framed', () => {
    const querySelector = vi.spyOn(document.head, 'querySelector')
    try {
      expect(findDeskHost()).toBeNull()
      expect(querySelector).not.toHaveBeenCalled()
      // Nor where there is no window, or the window has no parent.
      vi.stubGlobal('window', undefined)
      expect(findDeskHost()).toBeNull()
      vi.stubGlobal('window', { parent: null })
      expect(findDeskHost()).toBeNull()
      expect(querySelector).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
      querySelector.mockRestore()
    }
  })

  it('is no host, and does not throw, in a frame whose document has no querySelector', () => {
    const { win } = framed()
    vi.stubGlobal('window', win)
    vi.stubGlobal('document', { head: {} })
    try {
      expect(findDeskHost()).toBeNull()
      vi.stubGlobal('document', {})
      expect(findDeskHost()).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('in a frame, takes its parent as host from a tag in the head, never from one in the body', () => {
    const { win, posted } = framed()
    const meta = document.createElement('meta')
    meta.name = 'desk-host-origins'
    meta.content = HOST
    vi.stubGlobal('window', win)
    try {
      document.body.append(meta)
      expect(findDeskHost()).toBeNull()
      document.head.append(meta)
      findDeskHost()?.send({ desk: DESK_PROTOCOL, kind: 'hello' })
      expect(posted.map((p) => p.origin)).toEqual([HOST])
    } finally {
      vi.unstubAllGlobals()
      meta.remove()
    }
  })
})
